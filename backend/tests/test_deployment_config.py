import unittest

from fastapi.testclient import TestClient

from app.main import app, get_cors_origins


class DeploymentConfigTests(unittest.TestCase):
    def test_cors_defaults_to_both_local_frontend_origins(self):
        self.assertEqual(
            get_cors_origins(""),
            ["http://localhost:5173", "http://127.0.0.1:5173"],
        )

    def test_configured_origins_are_trimmed_deduplicated_and_keep_local_origins(self):
        self.assertEqual(
            get_cors_origins(" https://arrakis.example ,https://preview.example/ ,http://localhost:5173"),
            [
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "https://arrakis.example",
                "https://preview.example",
            ],
        )

    def test_render_health_check_endpoint_returns_success(self):
        response = TestClient(app).get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "healthy", "application": "ArrakisOS"})


if __name__ == "__main__":
    unittest.main()
