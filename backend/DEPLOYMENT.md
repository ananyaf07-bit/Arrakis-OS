# Render deployment

The repository-root `render.yaml` defines the FastAPI backend as a native
Python web service. Its service root is `backend`, so the build and start
commands run from this directory.

## Render configuration

- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health check path: `/api/health`
- Required service environment variable: `CORS_ORIGINS`

Set `CORS_ORIGINS` to the exact frontend origin, for example
`https://arrakis-os.vercel.app` (no path or trailing slash). Multiple origins
can be comma-separated, such as the production Vercel domain plus an approved
preview domain. The backend always retains `http://localhost:5173` and
`http://127.0.0.1:5173` for local development.

Render supplies `PORT` to the start command; do not hard-code a production
port. The `/api/health` endpoint returns a small successful response without
loading the synthetic risk model, making it suitable for Render health checks.

## Setup steps

1. In Render, create a Blueprint from this repository and select the `main`
   branch so Render reads the root `render.yaml`.
2. Set `CORS_ORIGINS` to the deployed Vercel frontend origin when prompted.
3. Deploy the `arrakis-os-api` web service and verify its `/api/health` URL.

For the later Vercel setup, set `VITE_API_URL` to the resulting Render service
origin. That frontend configuration is outside this backend deployment stage.
