import os, sys, json, urllib.request
BASE = os.environ["WAN_BASE"].split("/compatible-mode")[0]
KEY = os.environ["WAN_KEY"]
pairs = [a.split("=", 1) for a in sys.argv[1:]]
for out, tid in pairs:
    req = urllib.request.Request(BASE + "/api/v1/tasks/" + tid, headers={"Authorization": "Bearer " + KEY})
    with urllib.request.urlopen(req, timeout=40) as r:
        o = json.loads(r.read().decode("utf-8"))["output"]
    if o["task_status"] != "SUCCEEDED":
        print("skip", tid, o["task_status"]); continue
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with urllib.request.urlopen(o["video_url"], timeout=300) as r:
        data = r.read()
    open(out, "wb").write(data)
    print("wrote", out, len(data))
