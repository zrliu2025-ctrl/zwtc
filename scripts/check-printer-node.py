#!/usr/bin/env python3
"""Read-only node diagnostics, Python 3 standard library only.

No packages, files, queues, settings or print jobs are created on the node.
Targets are the specific devices supplied for this troubleshooting session.
"""
import argparse
import concurrent.futures
import datetime
import getpass
import json
import os
import platform
import plistlib
import shutil
import socket
import subprocess
import urllib.error
import urllib.request
from xml.parsers.expat import ExpatError


TARGETS = (
    ("hp-printer", "10.152.73.198", 631),
    ("hp-web", "10.152.73.198", 80),
    ("lab314-share-text", "10.182.90.96", 445),
    ("lab314-share-screenshot", "10.152.96.96", 445),
)
EXTRA_TARGETS = (
    ("hp-https", "10.152.73.198", 443),
    ("hp-lpd", "10.152.73.198", 515),
    ("hp-jetdirect", "10.152.73.198", 9100),
    ("lab314-netbios-text", "10.182.90.96", 139),
    ("lab314-netbios-screenshot", "10.152.96.96", 139),
    ("configured-model-service", "10.154.22.10", 8444),
)

# Fixed request, not a general command interface. IPP operation is read-only.
IPP_TEST = """{
 NAME \"Read-only printer status\"
 OPERATION Get-Printer-Attributes
 GROUP operation-attributes-tag
 ATTR charset attributes-charset utf-8
 ATTR language attributes-natural-language en
 ATTR uri printer-uri $uri
 ATTR keyword requested-attributes printer-make-and-model,printer-state,printer-state-reasons,printer-is-accepting-jobs,queued-job-count,marker-names,marker-levels
 STATUS successful-ok
}
"""


def run_tool(args, input_text=None, timeout=5):
    try:
        result = subprocess.run(args, input=input_text, capture_output=True,
                                text=True, timeout=timeout, check=False,
                                env=dict(os.environ, LANG="C", LC_ALL="C"))
        return {"exit_code": result.returncode,
                "stdout": result.stdout[:262144], "stderr": result.stderr[:2000]}
    except subprocess.TimeoutExpired:
        return {"error": "timeout"}
    except OSError as error:
        return {"error": type(error).__name__}


def tcp_probe(target, timeout=3):
    name, host, port = target
    result = {"name": name, "host": host, "port": port, "payload_bytes_sent": 0}
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect((host, port))
        result["status"] = "reachable"
    except socket.timeout:
        result["status"] = "timeout"
    except OSError as error:
        result["status"] = "unreachable"
        result["errno"] = error.errno
    finally:
        result["source_ipv4"] = sock.getsockname()[0]
        sock.close()
    return result


def parse_ipp_report(xml):
    report = plistlib.loads(xml.encode("utf-8"))
    tests = report.get("Tests", [])
    if not tests:
        return {"status": "invalid_response"}
    test = tests[0]
    if not str(test.get("StatusCode", "")).startswith("successful-"):
        return {"status": "query_failed", "ipp_status": test.get("StatusCode")}
    attrs = {}
    for group in test.get("ResponseAttributes", []):
        attrs.update(group)
    if "printer-state" not in attrs:
        return {"status": "invalid_response"}
    def values(value):
        return value if isinstance(value, list) else ([] if value is None else [value])
    names, levels = values(attrs.get("marker-names")), values(attrs.get("marker-levels"))
    supplies = []
    for i in range(min(32, max(len(names), len(levels)))):
        level = levels[i] if i < len(levels) else None
        supplies.append({"name": str(names[i])[:100] if i < len(names) else "supply-%s" % (i + 1),
                         "percent": level if type(level) is int and 0 <= level <= 100 else None})
    return {"status": "read", "model": str(attrs.get("printer-make-and-model", "unknown"))[:160],
            "printer_state": attrs.get("printer-state"),
            "state_reasons": values(attrs.get("printer-state-reasons"))[:24],
            "accepting_jobs": attrs.get("printer-is-accepting-jobs"),
            "queued_jobs": attrs.get("queued-job-count"), "supplies": supplies}


def platform_health(port):
    if not 1024 <= port <= 65535:
        return {"status": "invalid_port"}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open("http://127.0.0.1:%s/api/health" % port, timeout=4) as response:
            value = json.loads(response.read(2048))
            return {"http_status": response.status, "ok": value.get("ok") is True,
                    "version": value.get("version")}
    except (OSError, ValueError, urllib.error.URLError) as error:
        return {"status": "unavailable", "error": type(error).__name__}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extended", action="store_true")
    parser.add_argument("--platform-port", type=int)
    args = parser.parse_args()
    targets = TARGETS + (EXTRA_TARGETS if args.extended else ())
    tools = {name: shutil.which(name) for name in ("ip", "node", "python3", "lpstat", "ipptool", "ping")}
    report = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
              "read_only": True, "printing_permitted": False,
              "node": {"hostname": platform.node(), "system": platform.system(),
                       "architecture": platform.machine(), "kernel": platform.release(),
                       "user": getpass.getuser(), "uid": os.getuid(),
                       "python": platform.python_version()}, "tools": tools}
    if tools["ip"]:
        report["routes"] = []
        for host in dict.fromkeys(t[1] for t in targets):
            result = run_tool([tools["ip"], "-j", "-4", "route", "get", host])
            try:
                route = json.loads(result.get("stdout", "[]"))
                selected = [{k: r[k] for k in ("dst", "gateway", "dev", "prefsrc") if k in r} for r in route]
                report["routes"].append({"host": host, "routes": selected})
            except (ValueError, TypeError):
                report["routes"].append({"host": host, "status": "unavailable"})
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        report["tcp"] = list(pool.map(tcp_probe, targets))
    if args.extended and tools["ping"] and platform.system() == "Linux":
        gateways = [r["gateway"] for item in report.get("routes", []) for r in item.get("routes", []) if "gateway" in r]
        gateways = list(dict.fromkeys(gateways + ["10.152.0.1"]))[:3]
        report["gateway_ping"] = []
        for host in gateways:
            result = run_tool([tools["ping"], "-n", "-c", "2", "-W", "1", "-w", "3", host], timeout=4)
            report["gateway_ping"].append({"host": host, "status": "responded" if result.get("exit_code") == 0 else "no_response", "detail": result.get("stdout", "")[-1200:]})
    if args.platform_port:
        report["platform_tunnel"] = platform_health(args.platform_port)
    if report["tcp"][0]["status"] != "reachable":
        report["ipp"] = {"status": "not_queried", "reason": "ipp_port_unreachable"}
    elif not tools["ipptool"]:
        report["ipp"] = {"status": "not_queried", "reason": "ipptool_not_installed"}
    else:
        result = run_tool([tools["ipptool"], "-X", "-T", "5", "-V", "1.1",
                           "ipp://10.152.73.198/ipp/print", "/dev/stdin"], IPP_TEST, timeout=8)
        xml = result.get("stdout", "")
        try:
            report["ipp"] = parse_ipp_report(xml[xml.index("<?xml"):])
        except (ValueError, TypeError, KeyError, plistlib.InvalidFileException, ExpatError):
            report["ipp"] = {"status": "unavailable", "error": result.get("error", "invalid_response")}
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
