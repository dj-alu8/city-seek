"""The small part of JSON Schema that schema.json uses, so the tool needs no third-party package."""
import re

TYPES = {"object": dict, "array": list, "string": str, "boolean": bool}


def check(value, schema, root, path="$"):
    if "$ref" in schema:
        schema = root["$defs"][schema["$ref"].split("/")[-1]]
    kind = schema.get("type")
    if kind in TYPES and not isinstance(value, TYPES[kind]):
        raise ValueError(f"{path}: expected {kind}")
    if kind in ("number", "integer") and (isinstance(value, bool) or not isinstance(value, int if kind == "integer" else (int, float))):
        raise ValueError(f"{path}: expected {kind}")
    if "enum" in schema and value not in schema["enum"]:
        raise ValueError(f"{path}: {value!r} is not one of {schema['enum']}")
    if "pattern" in schema and not re.search(schema["pattern"], value):
        raise ValueError(f"{path}: {value!r} does not match {schema['pattern']}")
    if value is not None and not isinstance(value, (bool, str, list, dict)):
        if value < schema.get("minimum", value) or value > schema.get("maximum", value):
            raise ValueError(f"{path}: {value} is out of range")
    if isinstance(value, dict):
        known = schema.get("properties", {})
        for key in schema.get("required", []):
            if key not in value:
                raise ValueError(f"{path}: missing '{key}'")
        for key, item in value.items():
            if key in known:
                check(item, known[key], root, f"{path}.{key}")
            elif schema.get("additionalProperties") is False:
                raise ValueError(f"{path}: unknown field '{key}'")
            elif isinstance(schema.get("additionalProperties"), dict):
                check(item, schema["additionalProperties"], root, f"{path}.{key}")
    if isinstance(value, list):
        for i, item in enumerate(value):
            check(item, schema.get("items", {}), root, f"{path}[{i}]")
