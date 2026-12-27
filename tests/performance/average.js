import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
    stages: [
        { duration: "30s", target: 20 },
        { duration: "1m", target: 20 },
        { duration: "30s", target: 0 },
    ],
    thresholds: {
        http_req_failed: ["rate<0.02"],
        http_req_duration: ["p(95)<800", "p(99)<1500"],
    },
};

const BASE_URL = __ENV.TARGET_URL || "http://127.0.0.1:3003";

export default function () {
    const response = http.get(`${BASE_URL}/projects`);

    check(response, { "not 5xx": (item) => item.status < 500 });

    sleep(1);
}
