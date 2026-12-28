import os
import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api import runs
from app.db.database import Base, get_db
from app.db.models import EndpointModel, RunLogModel, SwaggerSpecModel, TestCaseModel


class LiveRegressionTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        db = Session(engine)
        self.addCleanup(db.close)
        self.db = db
        spec = SwaggerSpecModel(id="s", name="demo", raw_spec_json={})
        endpoint = EndpointModel(spec=spec, path="/items", method="GET", rule_hash="h")
        case = TestCaseModel(
            id="one", endpoint=endpoint, field_path="items", rule_hash="h",
            title="List", test_type="positive", validation_status="Valid",
            spec_json={"stable_key": "items::list",
                       "request": {"method": "GET", "path": "/items"},
                       "assertions": {"expected_status": 200, "schema_check": False}},
        )
        db.add(case)
        db.flush()
        db.add(RunLogModel(test_case=case, run_batch_id="first", status="PASS",
                           request_sent={"url": "https://v1.test/items"}))
        db.commit()
        app = FastAPI()
        app.include_router(runs.router)
        app.dependency_overrides[get_db] = lambda: db
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.start_patch(patch.object(runs.settings, "TARGET_BACKEND_V1_URL", "https://v1.test"))
        self.start_patch(patch.dict(os.environ, TARGET_BACKEND_V2_URL="https://v2.test/api/"))
        self.url = "/api/runs/regression/first"
        self.requests = []
        self.status = 404

        def respond(request):
            self.requests.append(str(request.url))
            if self.status is None:
                raise httpx.ConnectError("offline", request=request)
            return httpx.Response(self.status, json={})

        client = httpx.AsyncClient
        self.start_patch(patch.object(httpx, "AsyncClient", side_effect=lambda **kw:
                                     client(transport=httpx.MockTransport(respond), **kw)))

    def start_patch(self, item):
        self.addCleanup(item.stop)
        item.start()

    def test_replay_and_history(self):
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(self.requests, ["https://v2.test/api/items"])
        self.assertEqual(data["comparisons"], [
            dict(test_id="one", stable_key="items::list", v1="PASS", v2="FAIL",
                 outcome="REGRESSION")])
        self.assertEqual(self.db.query(RunLogModel).count(), 2)
        history = self.client.get("/api/runs/" + data["run_batch_id"]).json()
        self.assertEqual(history["summary"]["failed"], 1)
        meta = history["results"][0]["request_sent"]["_regression"]
        self.assertEqual(meta["baseline_batch_id"], "first")
        retry = self.client.post("/api/runs/regression/" + data["run_batch_id"])
        self.assertEqual(retry.status_code, 409)
        self.assertEqual(len(self.requests), 1)

    def test_v1_execute_still_works(self):
        self.status = 200
        response = self.client.post("/api/runs/execute", json={"spec_id": "s"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.requests, ["https://v1.test/items"])
        self.assertNotIn("_regression", response.json()["results"][0]["request_sent"])

    def test_wrong_baseline_target(self):
        self.db.query(RunLogModel).one().request_sent = {"url": "https://other.test/items"}
        self.db.commit()
        self.assertEqual(self.client.post(self.url).status_code, 409)
        self.assertEqual(self.requests, [])

    def test_network_error_is_inconclusive(self):
        self.status = None
        data = self.client.post(self.url).json()
        self.assertEqual(data["comparisons"][0]["outcome"], "INCONCLUSIVE")

    def test_missing_or_same_target_never_runs_v1(self):
        for target in ("", "https://v1.test/", "invalid"):
            os.environ["TARGET_BACKEND_V2_URL"] = target
            self.assertEqual(self.client.post(self.url).status_code, 503)
        self.assertEqual(self.requests, [])

    def test_unknown_batch(self):
        self.assertEqual(self.client.post(self.url + "x").status_code, 404)
        self.assertEqual(self.requests, [])

    def test_edited_case(self):
        self.db.get(TestCaseModel, "one").title = "updated"
        self.db.commit()
        self.assertEqual(self.client.post(self.url).status_code, 409)
        self.assertEqual(self.requests, [])

    def test_outcomes(self):
        self.assertEqual(runs._outcome("FAIL", "PASS"), "RECOVERED")
        self.assertEqual(runs._outcome("PASS", "PASS"), "UNCHANGED")
        self.assertEqual(runs._outcome("FAIL", "FAIL"), "UNCHANGED")
        self.assertEqual(runs._outcome("ERROR", "FAIL"), "INCONCLUSIVE")
