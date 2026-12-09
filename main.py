"""Local AI service. Talks ONLY to a local Ollama server (default localhost:11434).
Setup: `ollama pull qwen2.5vl:7b` (or llava / llama3.2-vision) and set OLLAMA_MODEL."""
import base64, json, os, re
from typing import List
import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5vl:7b")
ALLOWED = {"image/jpeg", "image/png", "image/webp"}
CATS = {"cosmetic", "functional_risk", "missing_item", "model_mismatch"}
CONF = {"high", "uncertain", "mismatch"}

app = FastAPI(title="Listing Inspector AI")

PROMPT = """You inspect secondhand marketplace listings from photos. Listing title: "{title}". Asking price: {cur}{price}.
Seller description: "{desc}"
Return ONLY JSON with this shape:
{{"identifiedItem":{{"claimedName":str,"visuallyVerifiedModel":str,"modelMatchConfidence":"high|uncertain|mismatch","mismatchNote":str}},
"findings":[{{"id":str,"imageIndex":int,"box2d":[ymin,xmin,ymax,xmax],"label":str,"category":"cosmetic|functional_risk|missing_item|model_mismatch","detail":str,"suggestedDeductionPct":int}}],
"missingAccessories":[str],"sellerQuestions":[str]}}
box2d uses 0-1000 coordinates relative to the image. imageIndex is 0-based in the order images were given.
Only report damage you can SEE. If an area is dark, blurry or occluded, add a finding with category functional_risk asking for a clearer photo instead of guessing damage.
Flag mismatches between the title/description and what the photos show as model_mismatch. suggestedDeductionPct is 0-30."""

def num(v, lo, hi, default=0.0):
    try: return max(lo, min(hi, float(v)))
    except (TypeError, ValueError): return default

def s(v, n=400): return str(v or "").strip()[:n]

def normalize(raw: dict, n_images: int, title: str) -> dict:
    item = raw.get("identifiedItem") or {}
    conf = item.get("modelMatchConfidence")
    findings = []
    for i, f in enumerate((raw.get("findings") or [])[:30]):
        if not isinstance(f, dict): continue
        b = f.get("box2d") if isinstance(f.get("box2d"), list) and len(f["box2d"]) == 4 else [0, 0, 1000, 1000]
        y0, x0, y1, x1 = [num(v, 0, 1000) for v in b]
        ymin, ymax, xmin, xmax = min(y0, y1), max(y0, y1), min(x0, x1), max(x0, x1)
        if ymax - ymin < 10: ymax = min(1000, ymin + 10)
        if xmax - xmin < 10: xmax = min(1000, xmin + 10)
        cat = f.get("category")
        findings.append({
            "id": s(f.get("id"), 40) or f"f{i+1}",
            "imageIndex": int(num(f.get("imageIndex"), 0, max(n_images - 1, 0))),
            "box2d": [round(ymin), round(xmin), round(ymax), round(xmax)],
            "label": s(f.get("label"), 80) or "Finding",
            "category": cat if cat in CATS else "cosmetic",
            "detail": s(f.get("detail")),
            "suggestedDeductionPct": int(num(f.get("suggestedDeductionPct"), 0, 30)),
        })
    seen = set()
    for f in findings:  # ensure unique ids
        while f["id"] in seen: f["id"] += "_"
        seen.add(f["id"])
    strs = lambda k: [s(x, 200) for x in (raw.get(k) or []) if x][:12] if isinstance(raw.get(k), list) else []
    return {
        "identifiedItem": {
            "claimedName": s(item.get("claimedName"), 120) or title,
            "visuallyVerifiedModel": s(item.get("visuallyVerifiedModel"), 120) or "Unknown",
            "modelMatchConfidence": conf if conf in CONF else "uncertain",
            "mismatchNote": s(item.get("mismatchNote")),
        },
        "findings": findings,
        "missingAccessories": strs("missingAccessories"),
        "sellerQuestions": strs("sellerQuestions"),
    }

def parse_json(text: str) -> dict:
    try: return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.S)
        if not m: raise HTTPException(502, "Model returned no JSON")
        try: return json.loads(m.group(0))
        except json.JSONDecodeError: raise HTTPException(502, "Model returned invalid JSON")

@app.get("/health")
async def health():
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            r = await c.get(f"{OLLAMA_URL}/api/tags")
        return {"status": "ok", "ollama": r.status_code == 200, "model": MODEL}
    except httpx.HTTPError:
        return {"status": "degraded", "ollama": False, "model": MODEL}

@app.post("/analyze")
async def analyze(images: List[UploadFile] = File(...), title: str = Form(...),
                  asking_price: float = Form(...), currency: str = Form("₹"), description: str = Form("")):
    if not 1 <= len(images) <= 4: raise HTTPException(422, "Send 1 to 4 images")
    b64 = []
    for im in images:
        if im.content_type not in ALLOWED: raise HTTPException(415, f"Unsupported type {im.content_type}")
        b64.append(base64.b64encode(await im.read()).decode())
    prompt = PROMPT.format(title=title, cur=currency, price=asking_price, desc=description)
    try:
        async with httpx.AsyncClient(timeout=300) as c:
            r = await c.post(f"{OLLAMA_URL}/api/chat", json={
                "model": MODEL, "stream": False, "format": "json", "options": {"temperature": 0.1},
                "messages": [{"role": "user", "content": prompt, "images": b64}]})
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise HTTPException(503, f"Local model unavailable: {e}")
    raw = parse_json(r.json().get("message", {}).get("content", ""))
    return normalize(raw if isinstance(raw, dict) else {}, len(b64), title)
