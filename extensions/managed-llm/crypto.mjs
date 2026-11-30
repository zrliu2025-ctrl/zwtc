import {createCipheriv,createDecipheriv,generateKeyPairSync,privateDecrypt,randomBytes,constants} from 'node:crypto';
import {linkSync,writeFileSync,unlinkSync,readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fail} from '../../core/util.mjs';

const memoryKey=randomBytes(32);
export function masterKey(databasePath,configured=process.env.ZW_MODEL_SECRET_KEY){
 if(configured){
  const key=Buffer.from(configured,/^[0-9a-f]{64}$/i.test(configured)?'hex':'base64');
  if(key.length!==32)throw Error('ZW_MODEL_SECRET_KEY 需要 32 字节的十六进制或 Base64 密钥');
  return key;
 }
 if(databasePath===':memory:')return memoryKey;
 const path=join(dirname(databasePath),'.model-secret.key');
 try{return readKey(path);}catch(e){if(e.code!=='ENOENT')throw e;}
 // Publish a fully written key atomically, including concurrent first starts.
 const tmp=path+'.'+randomBytes(12).toString('hex');
 writeFileSync(tmp,randomBytes(32),{mode:0o600,flag:'wx'});
 try{linkSync(tmp,path);}catch(e){if(e.code!=='EEXIST')throw e;}finally{unlinkSync(tmp);}
 return readKey(path);
}
function readKey(path){const key=readFileSync(path);if(key.length!==32)throw Error('模型主密钥文件无效');return key;}
export function encryptSecret(value,key){
 if(!value)return null;
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),bytes].map(b=>b.toString('base64')).join('.');
}
export function decryptSecret(value,key){
 if(!value)return '';
 const [iv,tag,bytes]=value.split('.').map(v=>Buffer.from(v,'base64'));
 const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAuthTag(tag);
 return Buffer.concat([decipher.update(bytes),decipher.final()]).toString('utf8');
}
export const maskSecret=value=>value?(value.length>4?'****'+value.slice(-4):'****'):null;
// Browser credentials travel as an encrypted envelope even in the request inspector.
export function transportKeys(){
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 return {jwk:publicKey.export({format:'jwk'}),open(box){
  try{
   const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(box.key,'base64'));
   const bytes=Buffer.from(box.data,'base64'),cipher=createDecipheriv('aes-256-gcm',key,Buffer.from(box.iv,'base64'));
   cipher.setAuthTag(bytes.subarray(-16));
   const secrets=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(0,-16)),cipher.final()]));
   return {api_key:secrets.api_key,custom_headers:secrets.custom_headers};
  }catch{fail(400,'SECRET_ENVELOPE','凭证加密会话已变化，请重新提交');}
 }};
}
