import parse, { type DOMNode, type HTMLReactParserOptions } from "html-react-parser";

const REACT_ATTRIBUTE_NAMES: Record<string, string> = {
  fetchpriority: "fetchPriority",
  imagesrcset: "imageSrcSet",
  imagesizes: "imageSizes",
};

function remapReactAttributes(node: DOMNode): void {
  if (!("attribs" in node) || !node.attribs) return;
  for (const [htmlName, reactName] of Object.entries(REACT_ATTRIBUTE_NAMES)) {
    if (htmlName in node.attribs) {
      node.attribs[reactName] = node.attribs[htmlName];
      delete node.attribs[htmlName];
    }
  }
}

const parseOptions: HTMLReactParserOptions = {
  replace(node) {
    remapReactAttributes(node);
  },
};

/** Parse legacy HTML into React nodes, using React's camelCase DOM props. */
export function parseLegacyHtml(html: string) {
  return parse(html, parseOptions);
}
