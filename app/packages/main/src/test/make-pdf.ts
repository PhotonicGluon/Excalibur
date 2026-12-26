/**
 * Builds a small, uncompressed PDF for tests.
 *
 * @param pageCount the number of pages, with each page saying "Hello from page N"
 * @param options extra options
 * @param options.padding number of unused bytes to add, to make the file larger
 * @param options.encrypted whether to declare the file as protected by a password that is not empty
 *      (nothing is actually encrypted, so it cannot be opened)
 * @param options.link a web address for the first line of each page to link to
 * @returns the bytes of the file
 */
export function makePDF(
    pageCount: number,
    options: { padding?: number; encrypted?: boolean; link?: string } = {},
): Uint8Array {
    const { padding = 0, encrypted = false, link } = options;
    const annotations = link
        ? ` /Annots [<</Type /Annot /Subtype /Link /Rect [50 690 300 730] /A <</S /URI /URI (${link})>>>>]`
        : "";

    // Objects 1 to 3 are the catalog, page tree and font; then each page has its object and content
    const pageIDs = Array.from({ length: pageCount }, (_, i) => 4 + 2 * i);
    const objects = [
        "<</Type /Catalog /Pages 2 0 R>>",
        `<</Type /Pages /Kids [${pageIDs.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount}>>`,
        "<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>",
    ];
    pageIDs.forEach((id, i) => {
        const content = `BT /F1 24 Tf 50 700 Td (Hello from page ${i + 1}) Tj ET`;
        objects.push(
            "<</Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] " +
                `/Resources <</Font <</F1 3 0 R>>>> /Contents ${id + 1} 0 R${annotations}>>`,
            `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
        );
    });
    objects.push(`<</Length ${padding}>>\nstream\n${" ".repeat(padding)}\nendstream`);

    let trailer = `/Size ${objects.length + 1} /Root 1 0 R`;
    if (encrypted) {
        const hash = `<${"ab".repeat(32)}>`;
        trailer += ` /Encrypt <</Filter /Standard /V 1 /R 2 /O ${hash} /U ${hash} /P -4>>`;
        trailer += ` /ID [<${"cd".repeat(16)}> <${"cd".repeat(16)}>]`;
    }

    let pdf = "%PDF-1.7\n";
    const offsets = objects.map((object, i) => {
        const offset = pdf.length;
        pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
        return offset;
    });

    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
    pdf += `trailer\n<<${trailer}>>\nstartxref\n${xref}\n%%EOF\n`;

    // Everything is ASCII, so each character is one byte
    return new TextEncoder().encode(pdf);
}
