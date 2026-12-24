"use client";

import { useState } from "react";

import { BrandLogo } from "@/components/flow/brand-logo";
import { BRAND_LOGOS } from "@/components/flow/brand-logos";
import { useT } from "@/lib/i18n/use-t";

import styles from "../about.module.css";

// Ánh xạ theo docs/EVENT-CATALOG.md §3 và libs/providers (sepay/payos/stripe.adapter.ts). Dữ liệu mẫu.
const SAMPLES = {
  sepay: {
    name: "SePay",
    input: {
      id: 92704,
      gateway: "Vietcombank",
      transferType: "in",
      transferAmount: 50000,
      content: "Chuyen tien mau",
      referenceCode: "MBVCB.3278907687",
      accountNumber: "0123499999",
    },
    data: {
      amount: 50000,
      currency: "VND",
      method: "bank_transfer",
      reference: "MBVCB.3278907687",
      memo: "Chuyen tien mau",
      providerTxnId: "92704",
    },
  },
  payos: {
    name: "PayOS",
    input: {
      code: "00",
      success: true,
      data: {
        amount: 50000,
        description: "Chuyen tien mau",
        reference: "FT26100712345",
        paymentLinkId: "124c33293c43417ab7879e14c8d9eb18",
        accountNumber: "0123499999",
      },
    },
    data: {
      amount: 50000,
      currency: "VND",
      method: "payment_link",
      reference: "FT26100712345",
      memo: "Chuyen tien mau",
      providerTxnId: "124c33293c43417ab7879e14c8d9eb18",
    },
  },
  stripe: {
    name: "Stripe",
    input: {
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: "pi_3Qexample",
          amount_received: 2000,
          currency: "usd",
          description: "Sample payment",
          payment_method_types: ["card"],
        },
      },
    },
    data: {
      amount: 2000,
      currency: "USD",
      method: "card",
      reference: "pi_3Qexample",
      memo: "Sample payment",
      providerTxnId: "pi_3Qexample",
    },
  },
} as const;

type Id = keyof typeof SAMPLES;

export function ShapeDemo() {
  const t = useT();
  const [id, setId] = useState<Id>("sepay");
  const sample = SAMPLES[id];
  const output = { type: "payment.received", source: id, normalized: true, data: { ...sample.data, raw: "__RAW__" } };
  // data.raw = body gốc nguyên vẹn; ở đây rút thành {…} cho gọn.
  const outputText = JSON.stringify(output, null, 2).replace('"__RAW__"', "{…}");

  return (
    <div className={styles.shape}>
      <fieldset className={styles.pick}>
        <legend className="sr-only">{t("about.shape.pick")}</legend>
        {(Object.keys(SAMPLES) as Id[]).map((key) => (
          <button key={key} type="button" aria-pressed={key === id} onClick={() => setId(key)}>
            <BrandLogo logo={BRAND_LOGOS[key]} size={16} />
            {SAMPLES[key].name}
          </button>
        ))}
      </fieldset>
      <div className={styles.shapeCols}>
        <figure>
          <figcaption>{t("about.shape.in")}</figcaption>
          <pre className={styles.code}>{JSON.stringify(sample.input, null, 2)}</pre>
        </figure>
        <figure>
          <figcaption>{t("about.shape.out")}</figcaption>
          <pre className={`${styles.code} ${styles.codeOut}`}>{outputText}</pre>
        </figure>
      </div>
      <p className={styles.note}>{t("about.shape.note")}</p>
    </div>
  );
}
