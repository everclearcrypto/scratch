export const NOTE_LINK_SCHEME = 'scratch-note';
const link = /scratch-note:\/\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9_-]{1,128})/;
const wholeLink = new RegExp(`^${link.source}$`);

export function noteLinkPattern(): RegExp {
  return new RegExp(`(?<![a-zA-Z0-9_-])${link.source}(?![a-zA-Z0-9_/?#-])`, 'g');
}

export function parseNoteLink(href: string): { library: string; id: string } | null {
  const match = wholeLink.exec(href);
  return match ? { library: match[1], id: match[2] } : null;
}

export const noteHref = (library: string, id: string) => `${NOTE_LINK_SCHEME}://${library}/${id}`;
