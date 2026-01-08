// 引入核心依赖
const express = require('express');
const cors = require('cors');
const { spawn, execSync } = require('child_process');
const app = express();

// 全局变量：存储当前执行的droidrun进程
let currentProcess = null;

// ====================== 核心修改1：配置跨域 + 基础中间件 ======================
// 放宽跨域限制，适配本地请求
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));
// 解析JSON请求体
app.use(express.json());
// 托管静态文件（前端页面：index.html/style.css）
app.use(express.static(__dirname));

// ====================== 检测设备接口 ======================
app.post('/detect-devices', (req, res) => {
  const { adbPath } = req.body;
  try {
    // 执行adb devices命令，强制UTF-8编码避免乱码
    const output = execSync(`${adbPath} devices`, { 
      encoding: 'utf-8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' } // 新增：UTF-8编码
    });
    // 解析设备列表
    const lines = output.split('\n').filter(line => line.trim() && !line.includes('List of devices attached'));
    const devices = lines.map(line => line.split('\t')[0].trim()).filter(Boolean);
    res.json({ success: true, devices });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

// ====================== 核心修改2：执行droidrun命令接口（重点） ======================
app.get('/run-command', (req, res) => {
  // 设置SSE响应头，支持实时日志推送
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  // 获取前端传递的参数
  const adbPath = decodeURIComponent(req.query.adbPath);
  const apiKey = decodeURIComponent(req.query.apiKey);
  const device = decodeURIComponent(req.query.device);
  const commandText = decodeURIComponent(req.query.commandText);

  // ====================== 关键修改：强制UTF-8编码 + 环境变量传参 ======================
  // 1. 强制设置UTF-8编码，解决GBK无法编码emoji的问题
  process.env.PYTHONIOENCODING = 'utf-8'; // Python输出编码
  process.env.LANG = 'zh_CN.UTF-8';       // 系统语言编码
  // 2. 环境变量传递ADB路径（旧版droidrun仅识别环境变量）
  process.env.ANDROID_ADB_PATH = adbPath;
  // 3. 环境变量传递API Key（兼容旧版：同时设置DEEPSEEK和OPENAI变量）
  process.env.DEEPSEEK_API_KEY = apiKey;
  process.env.OPENAI_API_KEY = apiKey;

  // ====================== 构造适配旧版droidrun的命令 ======================
  // 仅保留支持的参数：-p（provider）、-m（model）、--device、--api_base
  const droidrunCmd = `droidrun run -p DeepSeek -m deepseek-chat --device "${device}" --steps 35 --api_base "https://api.deepseek.com/v1" "${commandText}"`;
  
  // ====================== 执行命令：指定UTF-8编码 ======================
  currentProcess = spawn(droidrunCmd, { 
    shell: true,                // 启用shell执行命令
    stdio: 'pipe',              // 管道传递输出
    env: process.env,           // 继承上述设置的环境变量
    encoding: 'utf-8'           // 强制UTF-8编码，避免乱码
  });

  // 实时输出标准日志（stdout）
  currentProcess.stdout.on('data', (data) => {
    const log = data.toString().trim();
    res.write(`data: ${JSON.stringify({ log, type: 'info', finished: false })}\n\n`);
  });

  // 实时输出错误日志（stderr）
  currentProcess.stderr.on('data', (data) => {
    const log = data.toString().trim();
    res.write(`data: ${JSON.stringify({ log, type: 'error', finished: false })}\n\n`);
  });

  // 命令执行完成回调
  currentProcess.on('close', (code) => {
    const log = code === 0 ? '指令执行完成！' : `指令执行失败，退出码：${code}`;
    const type = code === 0 ? 'success' : 'error';
    res.write(`data: ${JSON.stringify({ log, type, finished: true })}\n\n`);
    res.end();
    currentProcess = null; // 清空进程
  });

  // 客户端断开连接时终止进程
  res.on('close', () => {
    if (currentProcess) {
      currentProcess.kill();
      currentProcess = null;
    }
    res.end();
  });
});

// ====================== 停止命令执行接口 ======================
app.post('/stop-command', (req, res) => {
  if (currentProcess) {
    currentProcess.kill();
    currentProcess = null;
    res.json({ success: true, message: '已停止执行' });
  } else {
    res.json({ success: false, message: '无正在执行的进程' });
  }
});

// ====================== 启动服务 ======================
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`DroidRun前端服务已启动：http://localhost:${PORT}`);
  console.log('请在浏览器中打开上述地址访问可视化控制台');
});