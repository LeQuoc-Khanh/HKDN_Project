"""Serve the built React dashboard and FastAPI on one local port."""
import os
from pathlib import Path
import sys
from threading import Thread
import socket
import time
import webbrowser

root = Path(__file__).resolve().parent
dist = root / "frontend" / "dist"
if not (dist / "index.html").exists():
    sys.exit("Build the frontend with npm ci and npm run build first.")
os.chdir(root / "backend")
sys.path.insert(0,str(root / "backend"))
import uvicorn
from fastapi.staticfiles import StaticFiles
from app.main import app

# Preserve /health, /api and /docs. Use the React app for the root page.
app.router.routes[:] = [r for r in app.routes if getattr(r, "path", None) != "/"]
app.mount("/", StaticFiles(directory=dist,html=True),name="frontend")
port = int(os.environ.get("LAB_PORT","5186"))
def show():
    for _ in range(60):
        try:
            with socket.create_connection(("127.0.0.1",port),timeout=.25):
                webbrowser.open(f"http://127.0.0.1:{port}/")
            return
        except OSError:
            time.sleep(.25)
if __name__ == "__main__":
    if "--open" in sys.argv:
        Thread(target=show,daemon=True).start()
    uvicorn.run(app, host="127.0.0.1",port=port)

