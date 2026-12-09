# Listing Flaw & Fair-Offer Inspector
1. DB: `createdb inspector && psql inspector -f db/schema.sql` (the server also exposes `npm run migrate`).
2. AI: `ollama pull qwen2.5vl:7b`, then `cd server-python && pip install -r requirements.txt && uvicorn main:app --port 8000` (env `OLLAMA_MODEL`, `OLLAMA_URL`).
3. API: `cd server-node && cp .env.example .env && npm i && npm start` (port 5000).
4. UI: `cd client && npm i && npm run dev` -> http://localhost:5173
