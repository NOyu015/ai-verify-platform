# AI 验证测试平台

使用 NVIDIA API 对比同一模型对原始问题和优化框架提示词的回答。

1. 从 [NVIDIA Build](https://build.nvidia.com/) 获取 API Key。
2. 在项目目录运行 `python3 serve.py`，然后打开 <http://127.0.0.1:8000/>。本地服务无需安装依赖。
3. 填写 API Key 并离开输入框，页面会读取 NVIDIA 返回的模型列表。也可以点击「加载模型」重试或刷新列表。
4. 选择支持聊天补全的模型，输入问题，点击「开始对比测试」。

直接打开 `index.html` 或使用静态托管时，浏览器默认直接访问 `https://integrate.api.nvidia.com/v1`。如果 NVIDIA 未允许网页来源的跨域请求，请使用上面的本地服务，或在「自定义 API 地址」中填入受信的 OpenAI 兼容代理地址（包含其 API 路径前缀，例如 `/v1`），再点击「加载模型」。代理需要支持 `GET /models` 和 `POST /chat/completions`。模型列表可能包含不支持聊天补全的模型。

页面不保存密钥。本地服务仅监听本机，并将密钥和请求转发到 NVIDIA。自定义代理也能看到密钥和请求内容，请只使用你信任的服务。

开发验证：使用 Node.js 22+ 运行 `node test_nvidia.mjs`。测试模拟 NVIDIA 响应，不需要真实密钥。