import os, sys, json, urllib.request
BASE = os.environ["WAN_BASE"].split("/compatible-mode")[0]
KEY = os.environ["WAN_KEY"]
for t in sys.argv[1:]:
    req = urllib.request.Request(BASE + "/api/v1/tasks/" + t, headers={"Authorization": "Bearer " + KEY})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            o = json.loads(r.read().decode("utf-8"))["output"]
        print(t[:8], o["task_status"], (o.get("video_url") or "")[:70], (o.get("message") or "")[:100])
    except Exception as e:
        print(t[:8], "ERR", str(e)[:200])
