import parseTomlString from '@iarna/toml/parse-string.js';
import stringifyTomlValue from '@iarna/toml/stringify.js';

const parseFn = typeof parseTomlString === 'function' ? parseTomlString : parseTomlString.default;
const stringifyFn = typeof stringifyTomlValue === 'function' ? stringifyTomlValue : stringifyTomlValue.default;

export const parseToml = (content) => {
    try {
        return parseFn(content);
    } catch (e) {
        console.error("Error parsing TOML:", e);
        throw new Error("Invalid TOML file");
    }
};

export const stringifyToml = (obj) => {
    try {
        return stringifyFn(obj);
    } catch (e) {
        console.error("Error stringifying TOML:", e);
        throw new Error("Could not convert object to TOML");
    }
};
