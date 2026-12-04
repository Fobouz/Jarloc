import YAML from 'yaml';

export const parseYaml = (content) => {
    try {
        return YAML.parse(content);
    } catch (e) {
        console.error("Error parsing YAML:", e);
        throw new Error("Invalid YAML file");
    }
};

export const stringifyYaml = (obj) => {
    try {
        return YAML.stringify(obj);
    } catch (e) {
        console.error("Error stringifying YAML:", e);
        throw new Error("Could not convert object to YAML");
    }
};
