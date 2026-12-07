(function (global) {
  "use strict";

  const calculator = global.LevainlyCalculator;
  if (!calculator || !calculator.BakerMath) {
    throw new Error("Load site/levainly/calculator.js before planner.js.");
  }

  const { BakerMath, DEFAULT_FORMULA } = calculator;
  const RECIPE = Object.freeze({
    hydration: DEFAULT_FORMULA.hydration,
    levain: DEFAULT_FORMULA.levain,
    salt: DEFAULT_FORMULA.salt,
    levainHydration: DEFAULT_FORMULA.levainHydration,
    addIns: DEFAULT_FORMULA.addIns
  });
  const DEFAULT_INPUT = Object.freeze({
    orderQuantity: 12,
    doughWeight: 800,
    ovenCapacity: 4,
    productionDate: "2026-12-04",
    pickupTime: "18:00",
    timing: Object.freeze({
      levainBuild: 240,
      mix: 30,
      bulk: 240,
      shape: 30,
      finalProof: 120,
      bake: 40,
      cooling: 120,
      ovenRecovery: 15,
      packingBuffer: 30
    })
  });
  const TIMING_FIELDS = Object.freeze({
    levainBuild: "Levain build",
    mix: "Mix",
    bulk: "Bulk fermentation",
    shape: "Divide and shape",
    finalProof: "Final proof",
    bake: "Bake",
    cooling: "Cooling",
    ovenRecovery: "Oven recovery",
    packingBuffer: "Packing buffer"
  });

  function allocateBatches(orderQuantity, ovenCapacity) {
    if (!Number.isSafeInteger(orderQuantity) || orderQuantity <= 0 ||
        !Number.isSafeInteger(ovenCapacity) || ovenCapacity <= 0) {
      throw new Error("Order quantity and oven capacity must be positive whole numbers.");
    }
    const count = Math.ceil(orderQuantity / ovenCapacity);
    return Array.from({ length: count }, (_, index) =>
      Math.min(ovenCapacity, orderQuantity - index * ovenCapacity)
    );
  }

  function isValidDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day;
  }

  function parsePickup(value) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new Error("Enter a valid pickup time in 24-hour HH:MM format.");
    }
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
  }

  function validate(input) {
    if (!input || typeof input !== "object") throw new Error("Enter the order and schedule details.");
    if (!Number.isSafeInteger(input.orderQuantity) || input.orderQuantity <= 0) {
      throw new Error("Order quantity must be a positive whole number.");
    }
    if (!Number.isFinite(input.doughWeight) || input.doughWeight <= 0) {
      throw new Error("Dough weight per piece must be greater than zero.");
    }
    if (!Number.isFinite(input.orderQuantity * input.doughWeight)) {
      throw new Error("Total dough weight is too large to calculate.");
    }
    if (!Number.isSafeInteger(input.ovenCapacity) || input.ovenCapacity <= 0) {
      throw new Error("Oven capacity must be a positive whole number.");
    }
    if (!isValidDate(input.productionDate)) {
      throw new Error("Enter a valid production date.");
    }
    if (!input.timing || typeof input.timing !== "object") {
      throw new Error("Enter all timing assumptions.");
    }
    Object.entries(TIMING_FIELDS).forEach(([key, label]) => {
      const value = input.timing[key];
      if (!Number.isInteger(value) || value < 0) {
        throw new Error(`${label} must be a non-negative whole number of minutes.`);
      }
    });
    if (input.timing.bake === 0) throw new Error("Bake duration must be greater than zero.");
  }

  function formatMinutes(minutes) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }

  function planProduction(input) {
    validate(input);
    const timing = input.timing;
    const pickupMinutes = parsePickup(input.pickupTime);
    const sizes = allocateBatches(input.orderQuantity, input.ovenCapacity);
    const totalDoughWeight = input.orderQuantity * input.doughWeight;
    const ingredients = BakerMath.amountsForDoughWeight(RECIPE, totalDoughWeight);
    if (ingredients.isWaterNegative || ingredients.isFlourNegative) {
      throw new Error("The fixed recipe produces an impossible ingredient split.");
    }

    // A 1:5:5 build uses 100% hydration seed, matching the fixed BakerMath recipe.
    const seed = ingredients.levain / 11;
    const buildFlour = ingredients.levain * 5 / 11;
    const buildWater = buildFlour;
    const seedParts = BakerMath.levainParts(seed, RECIPE.levainHydration);
    const levainBuild = {
      ratio: "1:5:5",
      seed,
      flour: buildFlour,
      water: buildWater,
      finalFlour: buildFlour + seedParts.flour,
      finalWater: buildWater + seedParts.water
    };

    const packingStart = pickupMinutes - timing.packingBuffer;
    const lastBakeEnd = packingStart - timing.cooling;
    const lastBakeStart = lastBakeEnd - timing.bake;
    const firstBakeStart = lastBakeStart - (sizes.length - 1) * (timing.bake + timing.ovenRecovery);

    const batches = sizes.map((quantity, index) => {
      const bakeStart = firstBakeStart + index * (timing.bake + timing.ovenRecovery);
      const bakeEnd = bakeStart + timing.bake;
      const finalProofEnd = bakeStart;
      const finalProofStart = finalProofEnd - timing.finalProof;
      const shapeEnd = finalProofStart;
      const shapeStart = shapeEnd - timing.shape;
      return {
        number: index + 1,
        quantity,
        doughWeight: quantity * input.doughWeight,
        shape: { start: shapeStart, end: shapeEnd },
        finalProof: { start: finalProofStart, end: finalProofEnd },
        bake: { start: bakeStart, end: bakeEnd },
        cooling: { start: bakeEnd, end: bakeEnd + timing.cooling },
        recovery: index < sizes.length - 1
          ? { start: bakeEnd, end: bakeEnd + timing.ovenRecovery }
          : null
      };
    });

    const bulkEnd = batches[0].shape.start;
    const bulkStart = bulkEnd - timing.bulk;
    const mixEnd = bulkStart;
    const mixStart = mixEnd - timing.mix;
    const levainEnd = mixStart;
    const levainStart = levainEnd - timing.levainBuild;
    if (levainStart < 0) {
      throw new Error(
        "This plan starts before 00:00 on the production day. Choose a later pickup time, fewer batches, or shorter timing assumptions."
      );
    }

    const preparation = {
      levain: { start: levainStart, end: levainEnd },
      mix: { start: mixStart, end: mixEnd },
      bulk: { start: bulkStart, end: bulkEnd }
    };
    const packing = { start: packingStart, end: pickupMinutes };
    const events = [];
    let sequence = 0;
    function addEvent(name, period, detail) {
      events.push({ name, start: period.start, end: period.end, detail, sequence: sequence++ });
    }

    addEvent("Levain build", preparation.levain, "Full order · 1:5:5 seed:flour:water");
    addEvent("Mix", preparation.mix, "Full order");
    addEvent("Bulk fermentation", preparation.bulk, "Full order");
    batches.forEach((batch) => {
      const detail = `Bake ${batch.number} · ${batch.quantity} pieces`;
      addEvent("Divide & shape", batch.shape, detail);
      addEvent("Final proof", batch.finalProof, detail);
      addEvent("Bake", batch.bake, detail);
      addEvent("Cool", batch.cooling, detail);
      if (batch.recovery) addEvent("Oven recovery", batch.recovery, `Before bake ${batch.number + 1}`);
    });
    addEvent("Packing buffer", packing, `Full order · pickup ${input.pickupTime}`);
    events.sort((a, b) => a.start - b.start || a.sequence - b.sequence);

    return {
      productionDate: input.productionDate,
      pickupTime: input.pickupTime,
      pickupMinutes,
      orderQuantity: input.orderQuantity,
      doughWeight: input.doughWeight,
      ovenCapacity: input.ovenCapacity,
      totalDoughWeight,
      recipe: RECIPE,
      ingredients,
      levainBuild,
      preparation,
      batches,
      packing,
      events
    };
  }

  const api = { RECIPE, DEFAULT_INPUT, allocateBatches, planProduction, formatMinutes };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.MicroBakeryPlanner = api;
  if (typeof document === "undefined") return;

  function initPlanner() {
    const form = document.getElementById("planner-form");
    if (!form) return;
    form.noValidate = true;

    const fieldIds = {
      orderQuantity: "order-quantity",
      doughWeight: "dough-weight",
      ovenCapacity: "oven-capacity",
      productionDate: "production-date",
      pickupTime: "pickup-time"
    };
    const timingIds = {
      levainBuild: "time-levain-build",
      mix: "time-mix",
      bulk: "time-bulk",
      shape: "time-shape",
      finalProof: "time-final-proof",
      bake: "time-bake",
      cooling: "time-cooling",
      ovenRecovery: "time-recovery",
      packingBuffer: "time-packing"
    };
    const fields = Object.fromEntries(Object.entries(fieldIds).map(([key, id]) => [key, document.getElementById(id)]));
    const timingFields = Object.fromEntries(Object.entries(timingIds).map(([key, id]) => [key, document.getElementById(id)]));
    const errorBox = document.getElementById("planner-error");
    const results = document.getElementById("plan-results");
    const printButton = document.getElementById("print-plan");
    const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

    function grams(value) {
      return `${wholeNumber.format(Math.round(value))} g`;
    }

    function numberValue(input) {
      return input.value.trim() === "" ? NaN : Number(input.value);
    }

    function readInput() {
      const values = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, numberValue(input)]));
      values.productionDate = fields.productionDate.value;
      values.pickupTime = fields.pickupTime.value;
      values.timing = Object.fromEntries(
        Object.entries(timingFields).map(([key, input]) => [key, numberValue(input)])
      );
      return values;
    }

    function setText(id, value) {
      document.getElementById(id).textContent = value;
    }

    function render(plan) {
      setText("plan-summary", `${plan.productionDate} · Pickup ${plan.pickupTime} · ${plan.orderQuantity} pieces · ${plan.batches.length} bakes`);
      setText("total-flour", grams(plan.ingredients.totalFlour));
      setText("total-water", grams(plan.ingredients.totalWater));
      setText("total-levain", grams(plan.ingredients.levain));
      setText("bowl-flour", grams(plan.ingredients.flour));
      setText("bowl-water", grams(plan.ingredients.water));
      setText("total-salt", grams(plan.ingredients.salt));
      setText("total-dough", grams(plan.totalDoughWeight));
      setText("build-seed", grams(plan.levainBuild.seed));
      setText("build-flour", grams(plan.levainBuild.flour));
      setText("build-water", grams(plan.levainBuild.water));
      setText("build-parts", `${grams(plan.levainBuild.finalFlour)} flour + ${grams(plan.levainBuild.finalWater)} water, including the seed`);
      setText("build-window", `${formatMinutes(plan.preparation.levain.start)}–${formatMinutes(plan.preparation.levain.end)}`);

      const batchList = document.getElementById("batch-list");
      batchList.replaceChildren();
      plan.batches.forEach((batch) => {
        const item = document.createElement("li");
        const title = document.createElement("strong");
        title.textContent = `Bake ${batch.number}`;
        const detail = document.createElement("span");
        detail.textContent = `${batch.quantity} pieces · ${grams(batch.doughWeight)} dough`;
        item.append(title, detail);
        batchList.appendChild(item);
      });

      const schedule = document.getElementById("schedule-list");
      schedule.replaceChildren();
      plan.events.forEach((event) => {
        const item = document.createElement("li");
        const time = document.createElement("div");
        time.className = "schedule-time";
        time.textContent = `${formatMinutes(event.start)}–${formatMinutes(event.end)}`;
        const stage = document.createElement("div");
        stage.className = "schedule-stage";
        const name = document.createElement("strong");
        name.textContent = event.name;
        const detail = document.createElement("span");
        detail.textContent = event.detail;
        stage.append(name, detail);
        const duration = document.createElement("span");
        duration.className = "schedule-duration";
        duration.textContent = `${event.end - event.start} min`;
        item.append(time, stage, duration);
        schedule.appendChild(item);
      });
    }

    function update() {
      try {
        const plan = planProduction(readInput());
        render(plan);
        errorBox.hidden = true;
        results.hidden = false;
        printButton.disabled = false;
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
        results.hidden = true;
        printButton.disabled = true;
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      update();
    });
    printButton.addEventListener("click", () => window.print());
    update();
  }

  initPlanner();
})(typeof globalThis !== "undefined" ? globalThis : this);
