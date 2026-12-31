import { token } from "../redact/vault.ts";
import type { Kind } from "../redact/detect.ts";
import { sanitize } from "./sanitize.ts";

export const labels: Record<Kind, string> = {
  phone: "手机号", landline: "固话", id_card: "身份证号", passport: "护照", travel_permit: "通行证", company_id: "信用代码",
  bank_card: "银行卡", fund_account: "资金账号", card_auth: "卡验证码", otp: "验证码", email: "邮箱", api_key: "密钥", name: "姓名",
};

export function display(text: string) {
  return sanitize(text.replace(token, (_, type: Kind, n: string) => "〔" + labels[type] + " " + n + "〕"));
}

export function renderer(write: (text: string) => void) {
  let pending = "";
  return {
    push(text: string) {
      const all = pending + text;
      pending = /(?:\[\[[^\]\n]{0,96}\]?|\[|\x1b(?:\[[0-?]{0,64}[ -/]{0,8}|\][^\x07\x1b]{0,96})?|[\ud800-\udbff])$/.exec(all)?.[0] ?? "";
      if (all.length > pending.length) write(display(all.slice(0, all.length - pending.length)));
    },
    end() {
      if (pending) write(display(pending));
      pending = "";
    },
  };
}
