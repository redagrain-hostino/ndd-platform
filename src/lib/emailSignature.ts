export const OFFICIAL_EMAIL_SIGNATURE = `Best Regards | Cordialement | Cumprimentos | مع أطيب التحيات
Reda GRAIN
Account Manager
T100 Technopark , Morocco
T : +212 531 031 186
www.hostino.com
info@hostino.com
The content of this email is confidential and intended for the recipient specified in the message only. It is strictly forbidden to share any part of this message with any third party, without a written consent of the sender. If you received this message by mistake, please reply to this message and follow with its deletion, so that we can ensure such a mistake does not occur in the future.`;

export const OFFICIAL_EMAIL_SIGNATURE_HTML = `
<div class="email-signature-block font-sans select-text border-t border-slate-200/80 pt-3 mt-3 dark:border-slate-800">
  <p class="text-[11px] font-semibold text-slate-700 dark:text-slate-300 tracking-tight mb-1.5">
    Best Regards | Cordialement | Cumprimentos | <span dir="rtl" class="font-medium">مع أطيب التحيات</span>
  </p>
  <div class="my-2.5">
    <img src="/logo.png" alt="Hostino Maroc" class="h-9 w-auto max-w-[170px] object-contain" />
  </div>
  <div class="space-y-0.5 my-2">
    <h4 class="text-sm sm:text-base font-bold text-[#0A3663] dark:text-sky-400 tracking-tight">
      Reda GRAIN
    </h4>
    <p class="text-xs font-normal text-slate-400 dark:text-slate-400">
      Account Manager
    </p>
  </div>
  <div class="space-y-0.5 text-[10.5px] font-medium text-slate-600 dark:text-slate-300 mb-2">
    <p>T100 Technopark , Morocco</p>
    <p>T : <a href="tel:+212531031186" class="hover:underline text-slate-600 dark:text-slate-300">+212 531 031 186</a></p>
    <p><a href="http://www.hostino.com/" target="_blank" rel="noopener noreferrer" class="text-[#0A3663] dark:text-sky-400 underline">www.hostino.com</a></p>
    <p><a href="mailto:info@hostino.com" class="text-[#0A3663] dark:text-sky-400 underline">info@hostino.com</a></p>
  </div>
  <p class="text-[9.5px] leading-relaxed text-slate-400 dark:text-slate-500 max-w-xl font-normal pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
    The content of this email is confidential and intended for the recipient specified in the message only. It is strictly forbidden to share any part of this message with any third party, without a written consent of the sender. If you received this message by mistake, please reply to this message and follow with its deletion, so that we can ensure such a mistake does not occur in the future.
  </p>
</div>
`;

export function appendSignature(bodyText: string): string {
  if (!bodyText) return OFFICIAL_EMAIL_SIGNATURE;
  if (bodyText.includes('Reda GRAIN') || bodyText.includes('Technopark')) {
    return bodyText;
  }
  return `${bodyText.trim()}\n\n${OFFICIAL_EMAIL_SIGNATURE}`;
}
