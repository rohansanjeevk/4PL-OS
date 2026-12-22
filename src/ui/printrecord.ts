// Only the allowlisted record goes into the print document. Never include surrounding team UI.
export function printRecord(node: HTMLElement, title = 'Print item custody') {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;right:0;border:0';
  frame.title = title;
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const style = doc.createElement('style');
  style.textContent = '@page{size:A4;margin:15mm}body{font:10pt/1.4 sans-serif;color:#111;overflow-wrap:anywhere}h2,h3{break-after:avoid}h3{border-top:1px solid #888;padding-top:8pt}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #ccc;padding:4pt}tr{break-inside:avoid}code{font-size:8pt}';
  doc.head.appendChild(style);
  doc.body.appendChild(node.cloneNode(true));
  frame.contentWindow!.onafterprint = () => frame.remove();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 120_000);
}
