export type PolicyBlock = { type: "heading" | "paragraph"; text: string };

/** Privacy copy. The same text is written to PRIVACY.md, and a test checks they match. */
export const policyBlocks: readonly PolicyBlock[] = [
  {
    type: "paragraph",
    text: "GitHub Cringe is a browser extension. It adds a clown button to a public repository page on github.com and shows how many people have marked it. The project is not affiliated with GitHub, Inc.",
  },
  { type: "heading", text: "Before you agree" },
  {
    type: "paragraph",
    text: 'The extension does not use the network until you press "Agree and enable" in its window. Until then it does not send the repository name, your GitHub profile, or a session.',
  },
  { type: "heading", text: "How the extension decides a repository is public" },
  {
    type: "paragraph",
    text: "The script runs on github.com pages you open yourself. It reads the visibility label in the repository header and a page flag. That check stays in the browser.",
  },
  {
    type: "paragraph",
    text: "If the repository is private or internal, if the page is not a repository, or if the extension cannot confirm that the repository is public, it does not send or store the name or URL.",
  },
  { type: "heading", text: "What is sent after you agree" },
  {
    type: "paragraph",
    text: "Requests go only to the GitHub Cringe server. The default build uses http://127.0.0.1:3000. A different address is possible when the extension is built with WXT_API_BASE_URL. Data is not sent to other sites or to analytics.",
  },
  {
    type: "paragraph",
    text: "From a public repository page the extension sends the owner name and the repository name. It does not send the numeric repository id from the page. The server resolves that id.",
  },
  {
    type: "paragraph",
    text: "Sign-in opens the GitHub Cringe server, then GitHub. The flow asks only for the public profile, with no access to email or repositories. The GitHub token is not stored in the extension. The extension receives its own session: the numeric user id, login, and avatar URL.",
  },
  {
    type: "paragraph",
    text: "The session is stored in the extension's local storage and sent in the Authorization header. It is not placed in the page URL. A one-time login code briefly appears in the redirect URL and is exchanged for the session immediately.",
  },
  {
    type: "paragraph",
    text: "You can add or remove a clown only after signing in. Each person has one mark per repository.",
  },
  { type: "heading", text: "What other people see" },
  {
    type: "paragraph",
    text: "Other people see only the total number of clowns. The list of people who reacted is not shown. Your own reaction is visible only to you.",
  },
  { type: "heading", text: "Lifetime and deletion" },
  {
    type: "paragraph",
    text: "The server session lasts 30 days. Logging out revokes it. Deleting the account deletes the user and their reactions. You can remove your own reaction with the same button without deleting the account.",
  },
  { type: "heading", text: "What the browser is told" },
  {
    type: "paragraph",
    text: "Firefox is told that the extension handles GitHub profile data, sign-in data, and information about the current github.com page. Those are the same data described above: the profile, the session, and the public repository name. Browsing history of other sites is not collected.",
  },
];

export function policyMarkdown(): string {
  const lines = ["# GitHub Cringe privacy policy", ""];
  for (const block of policyBlocks) {
    lines.push(block.type === "heading" ? `## ${block.text}` : block.text, "");
  }
  return lines.join("\n");
}
