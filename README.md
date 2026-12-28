# ArrakisOS

**Predictive Risk Intelligence & Safe Navigation**
An ML-powered decision-support prototype for hazard-aware navigation in resource-extraction environments.

ArrakisOS demonstrates how environmental risk estimates can be combined with terrain-aware pathfinding to help an operator compare routes through a simulated desert environment. The project uses a fictional Arrakis setting as its test environment; the underlying approach is relevant to problems such as mining logistics, disaster-response routing and remote operations.

<p align="left">
  <a href="https://arrakis-os.vercel.app"><strong>Live Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/ananyaf07-bit/Arrakis-OS"><strong>GitHub Repository</strong></a>
  &nbsp;·&nbsp;
  <a href="https://arrakis-os.onrender.com/docs"><strong>API Documentation</strong></a>
</p>

> **Prototype note:** ArrakisOS currently uses synthetic training data, a seeded simulated environment and in-memory backend state. Its risk outputs are model probabilities for the simulation, not measured or field-validated threat levels.

---

## What ArrakisOS does

ArrakisOS brings together four connected capabilities:

### 1. Machine-learning-based environmental risk prediction

- Generates a synthetic dataset of 5,000 rows using environmental features and simulated threat labels.
- Uses an 80/20 stratified split: 4,000 training rows and 1,000 held-out test rows.
- Trains a Gradient Boosting classifier on the training split.
- Applies the model to the simulated environment to produce a risk score for each of the 1,600 cells in a 40 × 40 world.
- Displays the spatial scores as a risk heatmap over the 3D terrain.

The model uses synthetic data. Its evaluation scores should not be interpreted as evidence of real-world sandworm, geological or environmental hazard prediction accuracy.

### 2. Risk-aware route optimisation

- Uses a backend A* pathfinding service to plan a route from the harvester to a selected spice field.
- Uses four-directional grid movement; rock cells are impassable.
- Considers both terrain movement cost and predicted risk probability.
- Enforces the available water budget when checking route feasibility.

The route objective uses the following movement-cost formulation:

```text
step cost = terrain movement cost + 2.0 × predicted risk probability
```

### 3. Threat events and rerouting

- Generates deterministic simulated environmental events from the world seed and simulation tick.
- Checks whether active events are close to the planned route (within a two-cell radius).
- Searches for a water-feasible alternative with lower threat exposure.
- Reports outcomes such as a successful reroute, no safer route, insufficient water or no relevant event.

Threat events are simulated. They are not live sensor detections. Events are generated when the simulation is explicitly advanced; Start/Pause changes the simulation status but does not automatically move the harvester or consume water.

### 4. Water-constrained navigation

- Uses a planning estimate of **one water unit per movement step**.
- Rejects a route when its estimated water requirement exceeds the available reserve.
- Includes water estimates in route comparisons.

This is a route-feasibility constraint, not a full water-management subsystem. The current prototype does not forecast settlement demand, allocate water between facilities or provide live water-consumption telemetry.

---

## Demo scenario

The dashboard includes a preconfigured scenario to make the rerouting behaviour reproducible during a presentation.

| Measure | Original route | Safer route |
|---|---:|---:|
| Movement steps | 14 | 14 |
| Terrain cost | 18 | 21 |
| Estimated water | 14 units | 14 units |
| Threat-exposure cells | 5 | 0 |

**Scenario:** route from `(0, 0)` to the spice field at `(7, 7)`, with a fixed critical threat at `(3, 0)`.

The safer route accepts **3 additional terrain-cost units (+16.7%)** while reducing the demonstration's threat exposure from **5 to 0**. The two routes have the same movement-step count, so their estimated water requirement is the same under the one-unit-per-step rule.

> This comparison is a deterministic, preconfigured demonstration. It is separate from the live ML risk heatmap and should not be presented as a measured field result.

---

## Model evaluation

The selected Gradient Boosting model was evaluated on a held-out split of the synthetic dataset.

| Metric | Score |
|---|---:|
| Precision | 66.87% |
| Recall | 57.52% |
| F1-score | 61.84% |
| ROC-AUC | 79.12% |

These figures describe performance on the generated synthetic dataset only. They do not establish real-world predictive performance, calibration or operational safety.

---

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| 3D visualisation | Three.js |
| Backend API | Python, FastAPI, Uvicorn |
| Machine learning | scikit-learn, NumPy |
| Pathfinding | A* search with terrain and risk-weighted movement cost |
| Hosting | Vercel (frontend), Render (backend) |
| Version control | Git, GitHub |

---

## Architecture overview

```mermaid
flowchart TD
    A[Seeded 40 × 40 desert world] --> B[Synthetic environmental dataset]
    B --> C[Gradient Boosting risk model]
    C --> D[Spatial risk scores for 1,600 cells]
    A --> E[FastAPI simulation services]
    D --> E
    E --> F[Risk-aware A* route planner]
    E --> G[Threat-event and rerouting logic]
    F --> H[React + Three.js dashboard]
    G --> H
    D --> H
```

The backend exposes the simulation, risk, event, route-planning and rerouting services through FastAPI. The frontend presents the 3D world, heatmap, alerts, route information and demo scenario.

### Main API routes

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Backend health check |
| `GET` | `/api/world?seed=42` | Generate or retrieve a seeded world |
| `GET` | `/api/risk?seed=42` | Get spatial risk predictions |
| `GET` | `/api/events` | Read simulated event information |
| `POST` | `/api/routes/plan` | Plan a water-feasible route |
| `POST` | `/api/routes/reroute` | Evaluate and plan a safer alternative |

Interactive API documentation is available at [`/docs`](https://arrakis-os.onrender.com/docs) on the deployed backend.

---

## Run locally

### Prerequisites

- Python 3.10 or newer
- Node.js 20.19+ or 22.12+
- npm
- Git

### 1. Clone the repository

```bash
git clone https://github.com/ananyaf07-bit/Arrakis-OS.git
cd Arrakis-OS
```

### 2. Start the backend

In a terminal:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The backend will be available at `http://127.0.0.1:8000`. Its interactive API documentation is at `http://127.0.0.1:8000/docs`.

### 3. Start the frontend

Open a **second terminal** from the project root:

```powershell
cd frontend
$env:VITE_API_URL="http://127.0.0.1:8000"
npm install
npm run dev
```

Open the local Vite URL shown in the terminal (normally `http://localhost:5173`). Keep both backend and frontend terminals running while using the local application.

To create a production frontend build:

```powershell
npm run build
```

---

## Deployment

The current hosted setup uses:

- **Frontend:** [Vercel](https://arrakis-os.vercel.app)
- **Backend:** [Render](https://arrakis-os.onrender.com)

The frontend deployment uses the environment variable:

```text
VITE_API_URL=https://arrakis-os.onrender.com
```

The backend uses `CORS_ORIGINS` to allow the deployed frontend origin:

```text
CORS_ORIGINS=https://arrakis-os.vercel.app
```

The backend is configured as a Render web service with `backend` as its root directory. The start command is:

```bash
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

**Hosting note:** The current Render free service may sleep after a period without requests. Its first request after sleeping can take longer while the service starts. For a live presentation, open the site and check the API connection before the demo begins.

---

## Current scope and limitations

ArrakisOS is a working simulation prototype, not a field-deployed operational system.

- The terrain, environmental features and threat events are synthetic or simulated.
- The model has not been calibrated or validated against real environmental sensor data.
- Risk probabilities are model outputs, not measured threat levels.
- Simulation state is held in memory and resets when the backend process restarts.
- The environment is a seeded 40 × 40 grid.
- The water model is a one-unit-per-step route constraint, not full water forecasting or allocation.
- The rerouting presentation scenario is preconfigured and deterministic.
- The prototype does not currently optimise extraction yield, coordinate a fleet or analyse transactions.

These limitations are intentional scope boundaries for the current prototype and should be considered before any real-world use.

---

## Future scope

Potential next steps include:

- Validate and recalibrate risk models using real environmental and sensor observations.
- Add live environmental data ingestion and additional hazard layers such as floods and slope instability.
- Extend the water model to consumption forecasting and allocation.
- Explore extraction-yield optimisation and multi-vehicle coordination.
- Scale from a single in-memory grid to larger spatial maps with persistent storage.
- Evaluate the system in controlled mining, disaster-logistics or remote-operations scenarios.

These are proposed extensions, not features currently implemented.

---

## Project information

- **Project:** ArrakisOS
- **Hackathon track:** Dunesday Hackathon — Track 2: Arrakis Pulse — The Spice & Sand Protocol
- **Team:** DOOMED
- **Contributor:** Ananya Kumari
- **Repository:** https://github.com/ananyaf07-bit/Arrakis-OS
- **Live demo:** https://arrakis-os.vercel.app

---

## Disclaimer

ArrakisOS is an educational hackathon prototype. It is not a certified safety, navigation or emergency-response system. Do not use its outputs to make real-world operational decisions. Any practical deployment would require validated data, domain-expert review, field testing and appropriate safety assurance.
