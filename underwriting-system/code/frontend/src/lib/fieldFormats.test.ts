import { describe, it, expect } from "vitest";
import {
  ENTITY_DISPLAY_TO_VALUE,
  US_STATES,
  finalizeCurrency,
  formatDate,
  maskCurrency,
  maskDate,
  maskEin,
  maskNaics,
  maskPercent,
  maskPhone,
  maskSsn,
  maskZip,
  monthsSince,
  parseDate,
  stateCodeFrom,
  validateDate,
  validateEin,
  validateEmail,
  validateNaics,
  validatePercent,
  validatePhone,
  validateSsn,
  validateState,
  validateZip,
} from "./fieldFormats";

// The shared field formats are the single source of truth for every form's masking + validation, so
// these pure tests pin the behavior once for Merchant Profile, Lender Information, and New Deal.

describe("input masks", () => {
  it("formats a phone progressively and caps at 10 digits", () => {
    expect(maskPhone("212")).toBe("212");
    expect(maskPhone("2125551212")).toBe("(212) 555-1212");
    expect(maskPhone("21255512129999")).toBe("(212) 555-1212");
    expect(maskPhone("abc212def555")).toBe("(212) 555");
  });

  it("formats SSN and EIN", () => {
    expect(maskSsn("123456789")).toBe("123-45-6789");
    expect(maskEin("123456789")).toBe("12-3456789");
    expect(maskEin("12")).toBe("12");
  });

  it("masks currency with a single decimal point and two decimals", () => {
    expect(maskCurrency("1234")).toBe("$1234");
    expect(maskCurrency("12.999")).toBe("$12.99");
    expect(maskCurrency("1.2.3")).toBe("$1.23");
    expect(maskCurrency("")).toBe("");
  });

  it("finalizes currency to grouped two-decimal form", () => {
    expect(finalizeCurrency("$1234")).toBe("$1,234.00");
    expect(finalizeCurrency("")).toBe("");
  });

  it("auto-formats a date MM/DD/YYYY as digits are typed", () => {
    expect(maskDate("1")).toBe("1");
    expect(maskDate("12")).toBe("12");
    expect(maskDate("123")).toBe("12/3"); // slash auto-appears starting the day group
    expect(maskDate("1212")).toBe("12/12");
    expect(maskDate("12122")).toBe("12/12/2"); // slash auto-appears starting the year group
    expect(maskDate("12122021")).toBe("12/12/2021");
    expect(maskDate("121220219999")).toBe("12/12/2021"); // capped at 8 digits
    expect(maskDate("ab12cd")).toBe("12"); // non-digits stripped
  });

  it("clamps percent to 0-100 and caps zip/naics digits", () => {
    expect(maskPercent("250")).toBe("100");
    expect(maskPercent("60")).toBe("60");
    expect(maskZip("123456")).toBe("12345");
    expect(maskNaics("7225110")).toBe("722511");
  });
});

describe("date helpers", () => {
  it("parses and rejects invalid calendar dates", () => {
    expect(parseDate("02/14/2021")).toEqual({ mo: 2, d: 14, y: 2021 });
    expect(parseDate("2/30/2021")).toBeNull(); // Feb 30 does not exist
    expect(parseDate("13/01/2021")).toBeNull();
    expect(parseDate("not-a-date")).toBeNull();
  });

  it("formats and round-trips", () => {
    expect(formatDate({ mo: 2, d: 4, y: 2021 })).toBe("02/04/2021");
  });

  it("monthsSince never goes negative for a future date", () => {
    expect(monthsSince({ mo: 1, d: 1, y: 4000 })).toBe(0);
    expect(monthsSince(null)).toBe(0);
  });
});

describe("state + entity helpers", () => {
  it("covers 56 states/territories and resolves codes", () => {
    expect(US_STATES).toHaveLength(56);
    expect(stateCodeFrom("New York (NY)")).toBe("NY");
    expect(stateCodeFrom("ca")).toBe("CA");
  });

  it("maps entity display labels to the API enum", () => {
    expect(ENTITY_DISPLAY_TO_VALUE["Sole Proprietorship"]).toBe("SoleProp");
    expect(ENTITY_DISPLAY_TO_VALUE["Corporation"]).toBe("Corp");
  });
});

describe("validators", () => {
  it("treats blank as valid unless required", () => {
    expect(validatePhone("")).toBeNull();
    expect(validatePhone("", { required: true })).toBe("Enter a phone number.");
    expect(validateEmail("", { required: true })).toBe("Enter an email address.");
  });

  it("validates phone / email / EIN / SSN format when present", () => {
    expect(validatePhone("(212) 555-1212")).toBeNull();
    expect(validatePhone("212555")).toBe("Enter a 10-digit phone number.");
    expect(validateEmail("a@b.co")).toBeNull();
    expect(validateEmail("not-an-email")).toBe("Enter a valid email address.");
    expect(validateEin("12-3456789")).toBeNull();
    expect(validateEin("123")).toBe("EIN must be 9 digits (NN-NNNNNNN).");
    expect(validateSsn("123-45-6789")).toBeNull();
    expect(validateSsn("123")).toBe("SSN must be 9 digits.");
  });

  it("validates naics / zip / state / date / percent", () => {
    expect(validateNaics("722511")).toBeNull();
    expect(validateNaics("7")).toBe("NAICS must be 2 to 6 digits.");
    expect(validateZip("11215")).toBeNull();
    expect(validateZip("112")).toBe("ZIP must be 5 digits.");
    expect(validateState("NY")).toBeNull();
    expect(validateState("ZZ")).toBe("Select a valid state.");
    expect(validateDate("02/14/2021")).toBeNull();
    expect(validateDate("2/30/2021")).toBe("Enter a valid date (mm/dd/yyyy).");
    expect(validatePercent("60")).toBeNull();
    expect(validatePercent("150")).toBe("Enter a value from 0 to 100.");
  });
});
