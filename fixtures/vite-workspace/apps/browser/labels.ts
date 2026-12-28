import { loadLiterals } from "@fixture/catalog/literals";

const label = await loadLiterals("en", "demo");
document.querySelector("output")!.textContent = label("demo.nested.label");
