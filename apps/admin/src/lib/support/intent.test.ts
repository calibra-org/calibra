import { describe, expect, it } from "vitest";

import { expectedPriority, initialIntent, intentShowsTopic, intentTopic } from "./intent";

const KEYS = ["payments", "orders", "feature_request", "feedback", "other"];

describe("initialIntent", () => {
    it("opens a feature-request entry on feedback and any other topic on a problem", () => {
        expect(initialIntent("question", "feature_request")).toBe("feedback");
        expect(initialIntent("feedback", "payments")).toBe("problem");
    });

    it("restores a saved intent and ignores garbage", () => {
        expect(initialIntent("question", null)).toBe("question");
        expect(initialIntent("urgent", undefined)).toBe("problem");
    });
});

describe("intentTopic", () => {
    it("files feedback as a feature request only when the text reads like one", () => {
        expect(intentTopic({ intent: "feedback", chosen: null, inferred: "feature_request", topicKeys: KEYS })).toBe(
            "feature_request",
        );
        expect(intentTopic({ intent: "feedback", chosen: "payments", inferred: "payments", topicKeys: KEYS })).toBe("feedback");
    });

    it("falls back when an operator removed the feedback topic", () => {
        expect(
            intentTopic({ intent: "feedback", chosen: null, inferred: null, topicKeys: ["payments", "feature_request"] }),
        ).toBe("feature_request");
        expect(intentTopic({ intent: "feedback", chosen: null, inferred: null, topicKeys: ["payments"] })).toBeNull();
    });

    it("takes the member's pick over the guess for a problem or a question", () => {
        expect(intentTopic({ intent: "problem", chosen: "orders", inferred: "payments", topicKeys: KEYS })).toBe("orders");
        expect(intentTopic({ intent: "question", chosen: null, inferred: "payments", topicKeys: KEYS })).toBe("payments");
        expect(intentTopic({ intent: "question", chosen: null, inferred: null, topicKeys: KEYS })).toBeNull();
    });

    it("asks for a topic only for a problem or a question", () => {
        expect(intentShowsTopic("problem")).toBe(true);
        expect(intentShowsTopic("feedback")).toBe(false);
    });
});

describe("expectedPriority", () => {
    it("is urgent only for the emergency, else the topic's default", () => {
        expect(expectedPriority({ emergency: true, topicPriority: "low" })).toBe("urgent");
        expect(expectedPriority({ emergency: false, topicPriority: "high" })).toBe("high");
        expect(expectedPriority({ emergency: false, topicPriority: null })).toBe("normal");
        expect(expectedPriority({ emergency: false, topicPriority: "bogus" })).toBe("normal");
    });
});
