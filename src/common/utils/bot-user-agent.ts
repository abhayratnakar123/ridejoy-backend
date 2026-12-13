/**
 * Robots and link previewers: search engines, social link unfurlers, uptime
 * checkers, headless browsers and scripts. Their visits are left out of
 * RideJoy's traveler insights (keep in step with the website's lib/analytics/bots.ts) so the numbers there are people.
 */
const BOT_UA =
  /bot\b|bot\/|crawl|spider|slurp|archiver|facebookexternalhit|facebookcatalog|meta-externalagent|embedly|preview|pinterest\/|whatsapp|telegram|discord|skype|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|python|curl|wget|httpclient|okhttp\/3|go-http|java\/|axios|node-fetch|undici|^node$|^$/i;

export function isBotUserAgent(ua: string | null | undefined): boolean {
  return BOT_UA.test((ua ?? '').trim());
}
