import * as TOML_LIB from '@iarna/toml';

// Handle default export vs named exports vs mixed (common Vite/CJS issue)
const TOML = TOML_LIB.default || TOML_LIB;

export const parseToml = (content) => {
    try {
        return TOML.parse(content);
    } catch (e) {
        console.error("Error parsing TOML:", e);
        throw new Error("Invalid TOML file");
    }
};

export const stringifyToml = (obj) => {
    try {
        return TOML.stringify(obj);
    } catch (e) {
        console.error("Error stringifying TOML:", e);
        throw new Error("Could not convert object to TOML");
    }
};
