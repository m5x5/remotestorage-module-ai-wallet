export const AI = { name: 'ai-wallet', builder: function (privateClient, publicClient) {
        privateClient.declareType("ai-wallet-config", {
            type: "object",
            properties: {
                endpoint: {
                    type: "string",
                    format: "uri",
                    default: "",
                },
                apiKey: {
                    type: "string",
                    default: "",
                },
                vlm: {
                    type: "string",
                    default: "",
                },
                llm: {
                    type: "string",
                    default: "",
                },
                sst: {
                    type: "string",
                    default: "",
                },
                tts: {
                    type: "string",
                    default: "",
                },
                enabledCapabilities: {
                    type: "array",
                    items: { type: "string" },
                    default: ["llm", "vlm", "sst", "tts"],
                },
            },
            required: [],
        });
        return {
            exports: {
                setConfig: function (config) {
                    return privateClient.storeObject("ai-wallet-config", "config", config);
                },
                getConfig: function () {
                    return privateClient.getObject("config");
                }
            }
        };
    }
};
