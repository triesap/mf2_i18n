import { prepare } from "@fixture/catalog/browser";

document.querySelector("button")!.onclick = async () => {
  const output = document.querySelector("output")!;
  try {
    const { t } = await prepare("fr-CA", ["demo", "format"]);
    output.textContent = [
      t("demo.greeting", { name: "Ada" }),
      t("format.plural", { count: 2 }),
      t("format.number", { value: 1234.5 }),
      t("format.date", { value: { type: "datetime", unixSeconds: 0 } }),
      t("format.money", { value: { type: "currency", value: 12, code: "CAD" } }),
    ].join(" | ");
  } catch (error) {
    output.textContent = String(error);
  }
};
