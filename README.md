# ArrakisOS

Predictive environmental intelligence and safe navigation for a simulated desert. Day 1 provides deterministic terrain generation with FastAPI and a React Canvas view.

## Run locally

Backend (Python 3.10+):

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.main:app --reload
```

Frontend (Node.js 20.19+ or 22.12+):

```powershell
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. FastAPI docs: http://localhost:8000/docs. The page loads seed 42 by default. To render seed 7, open http://localhost:5173/?seed=7. Return to seed 42 by opening http://localhost:5173/.
