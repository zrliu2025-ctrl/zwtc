# 智物注册登录页 · 动态主题视觉

本地登录页使用蓝白配色、透明 3D 助手、人与 Agent 及设备节点。桌面采用左右布局，手机将主题视觉收在表单上方。动画由 CSS 实现，包含漂浮、影子呼吸、节点浮动和连接线流动，跟随系统“减少动态效果”。动效不轮询后端；外观与主题切换仅更新本地界面。在切换标签、外观和密码显隐时，表单输入和滚动位置会保留。

主视觉使用内置 `image_gen` 工具生成，透明 PNG 原样保存到 [web/brand/zhiwu-assistant.png](../web/brand/zhiwu-assistant.png)。现有智物标志继续使用用户提供的原图。

## 生成提示词

Create a premium original 3D floating AI assistant character as a transparent PNG cutout for the login page of Zhiwu, a Chinese platform connecting people, agents and physical devices. This is a brand-new character, not an existing mascot. Single full character, centered on a square canvas, occupying about 78% of the image, no cropping. Design: elegant off-white ceramic rounded cuboid head, a broad glossy dark navy glass face visor with two simple softly glowing electric-blue vertical oval eyes and a tiny subtle friendly blue curved smile. Compact rounded white ceramic torso with a thin blue luminous seam, two small detached capsule-like hands hovering naturally beside its body. No legs, floating. Head and body have sophisticated beveled product-design details, small polished aluminum joints, restrained electric-blue translucent accents. Slight three-quarter view facing to the left, softly looking toward the login form. Warm, welcoming, intelligent, calm, with refined proportions; adult enterprise software aesthetic. High-end Cinema4D / Octane studio render, soft light from upper left, subtle ambient occlusion, realistic ceramic and glass, crisp edges, airy white and cobalt palette. The entire background must be genuinely transparent, with no opaque rectangle, no floor, no pedestal and no cast shadow baked into the canvas. No cat ears, no animal features, no headphones, no antenna, no wings, no extra characters, no text, no letters, no brand logos, no watermark, no busy props. Keep the outline clean for smooth CSS floating animation.

## 验证

- 在桌面浏览器、390 × 844 手机模拟视图和内置浏览器窄窗口检查登录与注册布局。
- 检查浅色、深色、注册与登录切换、密码显示、方向键切换标签。主题切换只更新相关内容，不重建登录表单或重启助手动画。
- 使用无真实账号的测试输入检查登录错误提示，检查外观切换后的输入保留。
- 注册页滚动 118.5px 后切换密码显示，确认位置保持 118.5px。
- 本地页面继续使用真实账号后端；测试没有新建用户账号。

当前为本地调试版本，主服务读取 `web/`。本次没有生成交付压缩包或发布站点。
