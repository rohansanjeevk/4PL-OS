/**
 * Hand the viewer a file. Inside the Claude artifact a page may not start a download itself, so the save
 * goes through the artifact's downloads capability; standalone it is an ordinary browser download.
 */
export async function saveFile(filename: string, text: string, type: string): Promise<string> {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (!d) return 'Saving files is not available in this view.';
    try {
      await d.save({ filename, data: text });
      return `Saved ${filename}.`;
    } catch {
      return 'The save was declined or failed.';
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return `Downloaded ${filename}.`;
}
