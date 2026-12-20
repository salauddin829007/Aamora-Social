#!/usr/bin/env python3
"""AAMORA host metrics agent. Bind to loopback; put behind an authenticated TLS proxy."""
import json, os, shutil, subprocess, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOKEN = os.environ.get("AAMORA_METRICS_TOKEN", "")
HOST = os.environ.get("AAMORA_METRICS_BIND", "127.0.0.1")
PORT = int(os.environ.get("AAMORA_METRICS_PORT", "9108"))
STARTED = time.time()

def read_mem():
    values = {}
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            for line in f:
                k, v = line.split(":", 1)
                values[k] = int(v.strip().split()[0]) * 1024
        total, available = values["MemTotal"], values.get("MemAvailable", 0)
        return {"total_bytes": total, "available_bytes": available,
                "used_bytes": total - available,
                "used_percent": round((total - available) / total * 100, 1) if total else None}
    except (OSError, ValueError, KeyError):
        return None

def gpu_metrics():
    cmd = ["nvidia-smi", "--query-gpu=index,name,utilization.gpu,memory.total,memory.used,temperature.gpu,power.draw",
           "--format=csv,noheader,nounits"]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=3, check=True)
        rows = []
        for line in p.stdout.strip().splitlines():
            parts = [x.strip() for x in line.split(",")]
            if len(parts) != 7: continue
            def number(x):
                try: return float(x)
                except ValueError: return None
            rows.append({"index": int(parts[0]), "name": parts[1], "utilization_percent": number(parts[2]),
                         "memory_total_mb": number(parts[3]), "memory_used_mb": number(parts[4]),
                         "temperature_c": number(parts[5]), "power_draw_w": number(parts[6])})
        return {"available": True, "devices": rows}
    except (OSError, subprocess.SubprocessError):
        return {"available": False, "devices": []}

def snapshot():
    disk = shutil.disk_usage("/")
    return {"schema_version": 1, "timestamp": int(time.time()), "uptime_seconds": int(time.time()-STARTED),
            "cpu_count": os.cpu_count(), "memory": read_mem(),
            "disk_root": {"total_bytes": disk.total, "used_bytes": disk.used,
                          "free_bytes": disk.free, "used_percent": round(disk.used/disk.total*100, 1) if disk.total else None},
            "gpu": gpu_metrics()}

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200); self.end_headers(); self.wfile.write(b'{"ok":true}'); return
        if self.path != "/v1/metrics":
            self.send_error(404); return
        supplied = self.headers.get("Authorization", "")
        if not TOKEN or supplied != "Bearer " + TOKEN:
            self.send_error(401); return
        body = json.dumps(snapshot(), separators=(",", ":")).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store"); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)
    def log_message(self, fmt, *args):
        print("metrics-agent:", fmt % args, flush=True)

if __name__ == "__main__":
    if len(TOKEN) < 32: raise SystemExit("AAMORA_METRICS_TOKEN must be a random secret of at least 32 characters")
    print(f"AAMORA metrics agent listening on {HOST}:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
