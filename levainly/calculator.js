(function (global) {
  "use strict";

  // JavaScript port of apps/Sourdough/Sourdough/Services/BakerMath.swift.
  // Every percentage is relative to total flour, including flour in the levain.
  const DEFAULT_FORMULA = Object.freeze({
    doughWeight: 1800,
    hydration: 75,
    levain: 20,
    salt: 2,
    levainHydration: 100,
    addIns: 0
  });

  function levainParts(weight, hydration) {
    const h = Math.max(hydration, 0) / 100;
    const flour = weight / (1 + h);
    return { flour, water: weight - flour };
  }

  function amountsForTotalFlour(formula, totalFlour) {
    const levain = totalFlour * formula.levain / 100;
    const parts = levainParts(levain, formula.levainHydration);
    const totalWater = totalFlour * formula.hydration / 100;
    const amounts = {
      flour: totalFlour - parts.flour,
      water: totalWater - parts.water,
      levain,
      salt: totalFlour * formula.salt / 100,
      addIns: totalFlour * formula.addIns / 100,
      totalFlour,
      totalWater,
      levainFlour: parts.flour,
      levainWater: parts.water
    };
    amounts.total = amounts.flour + amounts.water + amounts.levain + amounts.salt + amounts.addIns;
    amounts.isWaterNegative = amounts.water < -0.0001;
    amounts.isFlourNegative = amounts.flour < -0.0001;
    return amounts;
  }

  function totalFlourForDoughWeight(doughWeight, formula) {
    // The levain is already inside total flour and water, so it is not added again.
    const factor = 1 + (formula.hydration + formula.salt + formula.addIns) / 100;
    return factor > 0 ? doughWeight / factor : 0;
  }

  function amountsForDoughWeight(formula, doughWeight) {
    return amountsForTotalFlour(formula, totalFlourForDoughWeight(doughWeight, formula));
  }

  function reverse({ flour, water, levain, salt, addIns, levainHydration }) {
    const parts = levainParts(levain, levainHydration);
    const totalFlour = flour + parts.flour;
    const totalWater = water + parts.water;
    const pct = (value) => totalFlour > 0 ? value / totalFlour * 100 : 0;
    return {
      formula: {
        hydration: pct(totalWater),
        levain: pct(levain),
        salt: pct(salt),
        levainHydration,
        addIns: pct(addIns)
      },
      totalFlour,
      totalWater,
      doughWeight: flour + water + levain + salt + addIns,
      prefermentedFlour: pct(parts.flour)
    };
  }

  const BakerMath = Object.freeze({
    levainParts,
    amountsForTotalFlour,
    totalFlourForDoughWeight,
    amountsForDoughWeight,
    reverse
  });

  const api = { BakerMath, DEFAULT_FORMULA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LevainlyCalculator = api;

  if (typeof document === "undefined") return;

  function initCalculator() {
    const form = document.getElementById("formula-form");
    if (!form) return;
    form.noValidate = true;

    const inputIds = {
      doughWeight: "dough-weight",
      hydration: "hydration",
      levain: "levain",
      salt: "salt",
      levainHydration: "levain-hydration",
      addIns: "add-ins"
    };
    const inputs = Object.fromEntries(
      Object.entries(inputIds).map(([key, id]) => [key, document.getElementById(id)])
    );
    const output = {
      total: document.getElementById("result-total"),
      flour: document.getElementById("result-flour"),
      water: document.getElementById("result-water"),
      levain: document.getElementById("result-levain"),
      salt: document.getElementById("result-salt"),
      addIns: document.getElementById("result-addins"),
      levainParts: document.getElementById("levain-parts"),
      totals: document.getElementById("dough-totals")
    };
    const warning = document.getElementById("formula-warning");
    const validResults = document.getElementById("valid-results");
    const copyStatus = document.getElementById("copy-status");
    const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
    const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
    let latest = null;
    let calculatorInteracted = false;
    const analyticsEvents = new Set();

    function trackOnce(eventName) {
      if (analyticsEvents.has(eventName)) return;
      analyticsEvents.add(eventName);
      if (window.umami && typeof window.umami.track === "function") {
        window.umami.track(eventName);
      }
    }

    function grams(value) {
      return `${wholeNumber.format(Math.round(value))} g`;
    }

    function percent(value) {
      return `${decimal.format(value)}%`;
    }

    function showWarning(title, messages) {
      latest = null;
      validResults.hidden = true;
      warning.hidden = false;
      warning.replaceChildren();
      const heading = document.createElement("strong");
      heading.textContent = title;
      warning.appendChild(heading);
      messages.forEach((message) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = message;
        warning.appendChild(paragraph);
      });
      copyStatus.textContent = "";
    }

    function readFormula() {
      const values = {};
      const invalid = [];
      Object.entries(inputs).forEach(([key, input]) => {
        const value = input.value.trim() === "" ? NaN : Number(input.value);
        const isValid = Number.isFinite(value) && (key === "doughWeight" ? value > 0 : value >= 0);
        input.setAttribute("aria-invalid", String(!isValid));
        if (!isValid) invalid.push(key);
        values[key] = value;
      });
      return { values, invalid };
    }

    function update() {
      const { values, invalid } = readFormula();
      if (invalid.length > 0) {
        showWarning(
          "Check your formula",
          ["Enter a dough weight greater than zero and valid, non-negative numbers for every percentage."]
        );
        return;
      }

      const amounts = BakerMath.amountsForDoughWeight(values, values.doughWeight);
      const impossible = [];
      if (amounts.isWaterNegative) {
        impossible.push(
          `The levain already carries ${grams(amounts.levainWater)} of water, but ${percent(values.hydration)} hydration allows only ${grams(amounts.totalWater)} in the whole dough. Increase hydration, reduce levain, or use a stiffer levain.`
        );
      }
      if (amounts.isFlourNegative) {
        impossible.push(
          `The levain already carries ${grams(amounts.levainFlour)} of flour, which is more than the dough's ${grams(amounts.totalFlour)} total flour. Reduce the levain percentage or increase its hydration.`
        );
      }
      if (impossible.length > 0) {
        showWarning("Impossible formula", impossible);
        return;
      }

      latest = { values, amounts };
      warning.hidden = true;
      validResults.hidden = false;
      output.total.textContent = `${grams(amounts.total)} dough`;
      output.flour.textContent = grams(Math.max(0, amounts.flour));
      output.water.textContent = grams(Math.max(0, amounts.water));
      output.levain.textContent = grams(amounts.levain);
      output.salt.textContent = grams(amounts.salt);
      output.addIns.textContent = grams(amounts.addIns);
      output.levainParts.replaceChildren();
      const flourPart = document.createElement("strong");
      flourPart.textContent = grams(amounts.levainFlour) + " flour";
      const waterPart = document.createElement("strong");
      waterPart.textContent = grams(amounts.levainWater) + " water";
      output.levainParts.append(flourPart, document.createTextNode(" + "), waterPart);
      output.totals.textContent = `Total flour ${grams(amounts.totalFlour)} · Total water ${grams(amounts.totalWater)}`;
      copyStatus.textContent = "";
      if (calculatorInteracted) trackOnce("levainly_calculator_complete");
    }

    function formulaText() {
      if (!latest) return "";
      const { values, amounts } = latest;
      return [
        "Levainly sourdough formula",
        "",
        `Target dough weight: ${grams(values.doughWeight)}`,
        `Hydration: ${percent(values.hydration)}`,
        `Levain: ${percent(values.levain)} of total flour`,
        `Salt: ${percent(values.salt)}`,
        `Levain hydration: ${percent(values.levainHydration)}`,
        `Add-ins: ${percent(values.addIns)}`,
        "",
        "ADD TO YOUR BOWL",
        `Flour: ${grams(Math.max(0, amounts.flour))}`,
        `Water: ${grams(Math.max(0, amounts.water))}`,
        `Levain: ${grams(amounts.levain)}`,
        `Salt: ${grams(amounts.salt)}`,
        `Add-ins: ${grams(amounts.addIns)}`,
        "",
        `The levain contains ${grams(amounts.levainFlour)} flour and ${grams(amounts.levainWater)} water.`,
        `Total flour: ${grams(amounts.totalFlour)}; total water: ${grams(amounts.totalWater)}.`,
        "Ingredient amounts are rounded to the nearest gram."
      ].join("\n");
    }

    async function copyText(text) {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error("Copy command was unavailable");
    }

    form.addEventListener("input", () => {
      calculatorInteracted = true;
      update();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      calculatorInteracted = true;
      update();
    });
    document.getElementById("reset-formula").addEventListener("click", () => {
      Object.entries(inputs).forEach(([key, input]) => { input.value = DEFAULT_FORMULA[key]; });
      update();
    });
    document.getElementById("copy-results").addEventListener("click", async () => {
      if (!latest) return;
      try {
        await copyText(formulaText());
        copyStatus.textContent = "Formula copied to your clipboard.";
      } catch (error) {
        copyStatus.textContent = "Copy is unavailable in this browser. Use Print to keep a copy.";
      }
    });
    document.getElementById("print-results").addEventListener("click", () => window.print());
    document.querySelectorAll('a[href^="mailto:"][href*="Levainly%20Founder%20Access"]').forEach((link) => {
      link.addEventListener("click", () => trackOnce("levainly_cta_click"));
    });
    update();
  }

  initCalculator();
})(typeof globalThis !== "undefined" ? globalThis : this);
