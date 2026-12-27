import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
    vus: 5,
    duration: "30s",
    thresholds: {
        http_req_failed: ["rate<0.01"],
        http_req_duration: ["p(95)<500"],
    },
};

const BASE_URL = __ENV.TARGET_URL || "http://127.0.0.1:3003";

export default function () {
    const response = http.get(`${BASE_URL}/projects`);

    check(response, { "auth gate 401": (item) => item.status === 401 });

    sleep(0.5);
}
