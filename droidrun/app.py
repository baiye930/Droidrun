import streamlit as st
import asyncio
import os
import subprocess
from droidrun import DroidAgent
from llama_index.llms.openai import OpenAI

# 页面配置
st.set_page_config(page_title="Droidrun 控制台", layout="wide")

# --- 辅助函数：检查 ADB 连接 ---
def check_adb():
    try:
        result = subprocess.check_output(["adb", "devices"]).decode("utf-8")
        lines = [line for line in result.split('\n') if line.strip()]
        return len(lines) > 1 # 第一行是 List of devices attached
    except:
        return False

st.title("🤖 Droidrun Mobile Agent")

# 侧边栏配置
with st.sidebar:
    st.header("1. 连接状态")
    if check_adb():
        st.success("手机已连接 (ADB Ready)")
    else:
        st.error("未检测到手机，请检查 USB 调试")
    
    st.divider()
    st.header("2. API 配置")
    api_key = st.text_input("DeepSeek API Key", type="password")
    model_name = st.selectbox("选择模型", ["deepseek-chat", "deepseek-reasoner"])

# 主界面
task_input = st.text_area("输入指令 (例如: 打开抖音并点赞第一个视频)", height=100)
run_button = st.button("🚀 启动智能体", use_container_width=True)

log_placeholder = st.container()

async def run_agent(task):
    if not api_key:
        st.error("错误: 请在侧边栏输入 DeepSeek API Key")
        return

    # 配置环境变量（有些 Droidrun 版本内部会优先读这个）
    os.environ["OPENAI_API_KEY"] = api_key
    os.environ["OPENAI_API_BASE"] = "https://api.deepseek.com"

    # 1. 构建 DeepSeek LLM (通过 OpenAI 适配)
    llm = OpenAI(
        model=model_name,
        api_key=api_key,
        api_base="https://api.deepseek.com",
        is_chat_model=True
    )

    try:
        with log_placeholder:
            st.info("🔄 正在初始化 Droidrun 引擎...")
            
            # 2. 初始化 Agent
            # 注意：传入 llms={"default": llm} 确保不去找 google_genai
            agent = DroidAgent(
                goal=task,
                llms={"default": llm}
            )

            st.write("🏃 Agent 运行中... 请观察手机屏幕")
            
            # 3. 运行任务
            result = await agent.run()
            
            st.success("✅ 任务完成！")
            st.json(result)

    except Exception as e:
        st.error(f"❌ 运行中发生错误: {str(e)}")
        st.code(str(e))

if run_button and task_input:
    asyncio.run(run_agent(task_input))