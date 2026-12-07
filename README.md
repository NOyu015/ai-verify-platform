# AI 验证测试平台

使用 NVIDIA API 对比同一模型对原始问题和优化框架提示词的回答。

1. 打开 [AI 验证测试平台](https://deluxe-cheesecake-f91975.netlify.app/)，无需运行本地服务。
2. 从 [NVIDIA Build](https://build.nvidia.com/) 获取 API Key。
3. 填写 API Key 并离开输入框，页面会读取 NVIDIA 返回的模型列表。也可以点击「加载模型」重试或刷新列表。
4. 选择支持聊天补全的模型，输入问题，点击「开始对比测试」。

Netlify 站点通过同源的 `/v1` Edge Function 将请求转发给 NVIDIA，避免浏览器跨域限制并支持流式响应。模型列表会过滤已知的非聊天模型，并在可用时默认选择 GLM。

本地开发可在项目目录运行 `python3 serve.py`，然后打开 <http://127.0.0.1:8000/>。如果使用其他托管服务，请为 `/v1/models` 和 `/v1/chat/completions` 配置转发，或在「自定义 API 地址」中填入受信的 OpenAI 兼容代理地址（包含 API 路径前缀），再点击「加载模型」。

页面不保存密钥。站点代理会把密钥和请求转发到 NVIDIA；如需配置自定义代理，请只使用你信任的服务。

开发验证：使用 Node.js 22+ 运行 `node test_nvidia.mjs` 和 `node test_edge.mjs`，使用 Python 3 运行 `python3 -B -m unittest test_serve`。测试模拟 NVIDIA 响应，不需要真实密钥。