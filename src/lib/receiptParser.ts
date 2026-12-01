import { FIELD_LIMITS, ParseReceiptResult, ParsedReceiptLine } from '../types';
import { parseDecimalInput, round2, round3 } from './format';

/**
 * Tolerant parser for Gemini receipt extraction output:
 * Supports both 4-column and 5-column formats:
 * DESCRICAO_DO_PRODUTO | QUANTIDADE | PRECO_UNITARIO | PRECO_TOTAL | DESCONTO (optional)
 * Also attaches standalone "desconto sobre o item" lines to the preceding item automatically.
 */
export function parseGeminiReceiptText(rawText: string): ParseReceiptResult {
  const items: ParsedReceiptLine[] = [];
  const errors: { lineNumber: number; raw: string; reason: string }[] = [];

  const lines = rawText.split(/\r?\n/);

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith('```') || /^[-_=| ]+$/.test(trimmed)) {
      return;
    }

    const cleanedLine = trimmed.replace(/^(\d+[.)]\s+|[-*•]\s+)/, '').trim();
    const unbordered = cleanedLine.replace(/^\|/, '').replace(/\|$/, '').trim();
    const parts = unbordered.split('|').map((p) => p.trim());

    if (parts.length < 3) {
      // Check if it's a standalone "desconto sobre o item - 3.16" line referring to previous item
      if (/desconto/i.test(trimmed) && items.length > 0) {
        const match = trimmed.match(/[-–]?\s*R?\$?\s*(\d+[.,]\d{1,2})\s*$/);
        if (match) {
          const disc = round2(Math.abs(parseDecimalInput(match[1])));
          if (Number.isFinite(disc) && disc > 0) {
            const prev = items[items.length - 1];
            prev.discount = round2(prev.discount + disc);
            prev.totalPrice = round2(Math.max(0, prev.totalPrice - disc));
            return;
          }
        }
      }
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: 'Formato inválido (esperado 4 ou 5 colunas separadas por "|").',
      });
      return;
    }

    const upperDesc = parts[0].toUpperCase();
    if (
      upperDesc.includes('DESCRICAO_DO_PRODUTO') ||
      upperDesc === 'DESCRICAO' ||
      upperDesc === 'DESCRIÇÃO' ||
      upperDesc === 'PRODUTO'
    ) {
      return;
    }

    // Handle standalone pipe-formatted discount line like "DESCONTO SOBRE O ITEM | 1 | -3.16 | -3.16"
    if (/^DESCONTO\b/i.test(upperDesc) && items.length > 0) {
      const candidateVal = parseDecimalInput(parts[parts.length - 1]) || parseDecimalInput(parts[2]);
      if (Number.isFinite(candidateVal) && candidateVal !== 0) {
        const disc = round2(Math.abs(candidateVal));
        const prev = items[items.length - 1];
        prev.discount = round2(prev.discount + disc);
        prev.totalPrice = round2(Math.max(0, prev.totalPrice - disc));
        return;
      }
    }

    const description = parts[0].replace(/\s+/g, ' ').trim().slice(0, FIELD_LIMITS.RECEIPT_TEXT_MAX);
    if (!description) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: 'Descrição do produto vazia.',
      });
      return;
    }

    const qtyRaw = parts[1].replace(/[a-zA-Z]+$/g, '').trim();
    const quantity = parseDecimalInput(qtyRaw);
    const unitPrice = parseDecimalInput(parts[2]);
    let parsedTotal = parts.length >= 4 ? parseDecimalInput(parts[3]) : NaN;
    let discount = 0;

    if (parts.length >= 5 && parts[4] !== '') {
      const parsedDiscount = parseDecimalInput(parts[4]);
      if (Number.isFinite(parsedDiscount)) {
        discount = round2(Math.abs(parsedDiscount));
      }
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: `Quantidade inválida: "${parts[1]}".`,
      });
      return;
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      errors.push({
        lineNumber,
        raw: trimmed,
        reason: `Preço unitário inválido: "${parts[2]}".`,
      });
      return;
    }

    const expectedGross = round2(quantity * unitPrice);

    if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
      if (parts.length === 3) {
        parsedTotal = expectedGross;
      } else {
        errors.push({
          lineNumber,
          raw: trimmed,
          reason: `Preço total inválido: "${parts[3]}".`,
        });
        return;
      }
    }

    // Reconcile net totalPrice with discount smartly:
    // - If discount column is > 0 and parsedTotal looks like gross (~ qty * unitPrice), subtract discount.
    // - If discount column is > 0 and parsedTotal already looks like net (~ expectedGross - discount), keep parsedTotal as net.
    // - If no discount column was given, check if parsedTotal is clearly lower than expectedGross (> R$ 0.05 difference) -> infer discount!
    let netTotal = round2(parsedTotal);
    if (discount > 0) {
      const diffFromGross = Math.abs(parsedTotal - expectedGross);
      const diffFromNet = Math.abs(parsedTotal - Math.max(0, expectedGross - discount));
      if (diffFromGross <= diffFromNet) {
        netTotal = round2(Math.max(0, parsedTotal - discount));
      } else {
        netTotal = round2(parsedTotal);
      }
    } else if (expectedGross - parsedTotal > 0.05) {
      discount = round2(expectedGross - parsedTotal);
      netTotal = round2(parsedTotal);
    }

    const parsed: ParsedReceiptLine = {
      lineNumber,
      raw: trimmed,
      description,
      quantity: round3(quantity),
      unitPrice: round2(unitPrice),
      discount: round2(Math.max(0, discount)),
      totalPrice: round2(Math.max(0, netTotal)),
    };
    items.push(parsed);
  });

  return { items, errors };
}
