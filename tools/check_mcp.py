"""Probe the configured stdio servers without editing any documents."""
import json
import os
from pathlib import Path
import subprocess
import signal
import tomllib

ROOT = Path(__file__).resolve().parents[1]
CHECKS = {
    "blender": ("get_scene_info", {"user_prompt": "Check scene connectivity"}),
    "photocraft": ("session_list", {}),
    "lightcraft": ("agent_folders", {}),
    "solidcraft": ("inspect_design", {}),
}


def check(name, config):
    tool, args = CHECKS[name]
    messages = [
        dict(id=1, method="initialize", params=dict(protocolVersion="2025-06-18",
             capabilities={}, clientInfo=dict(name="design", version="1"))),
        dict(method="notifications/initialized"),
        dict(id=2, method="tools/list"),
        dict(id=3, method="tools/call", params=dict(name=tool, arguments=args)),
    ]
    replies = {}
    def timeout(*_):
        raise RuntimeError("MCP response timed out")
    signal.signal(signal.SIGALRM, timeout)
    with subprocess.Popen([config["command"], *config["args"]], text=True,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL,
                          env={**os.environ, **config.get("env", {})}) as proc:
        signal.alarm(60)
        try:
            for message in messages:
                print(json.dumps(dict(jsonrpc="2.0", **message)), file=proc.stdin, flush=True)
                if "id" in message:
                    for line in proc.stdout:
                        reply = json.loads(line)
                        if reply.get("id") == message["id"]:
                            if "error" in reply:
                                raise RuntimeError(reply["error"])
                            replies[message["id"]] = reply
                            break
                    else:
                        raise RuntimeError("Server closed before replying. Check app and uv access.")
        finally:
            signal.alarm(0)
            proc.stdin.close()
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()
    tools = replies[2]["result"]["tools"]
    if not any(t["name"] == tool for t in tools):
        raise RuntimeError(f"Missing {tool}")
    result = replies[3]["result"]
    body = " ".join(c.get("text", "") for c in result["content"])
    print(f"{name} ({len(tools)} tools) {tool}: {body[:200]}")
    return bool(body) and not result.get("isError") and not body.lower().startswith("error")


if __name__ == "__main__":
    servers = tomllib.loads((ROOT / ".codex/config.toml").read_text())["mcp_servers"]
    ok = True
    for name in CHECKS:
        try:
            ok = check(name, servers[name]) and ok
        except (OSError, subprocess.TimeoutExpired, KeyError, ValueError, RuntimeError) as exc:
            print(name, exc)
            ok = False
    raise SystemExit(0 if ok else 1)
