// arquivo: frontend/src/utils/docxTranspose.js
// Transposição 100% local (offline) de arquivos .docx preservando formatação Word (fontes, cores, tabelas, negrito).
import JSZip from 'jszip';
import { processarCifraCompleta } from './musicLogic';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const SPECIAL_TAGS = ['drawing', 'pict', 'AlternateContent', 'shape', 'sym', 'object', 'br', 'tab'];

const hasSpecialContent = (runEl) => {
  for (const child of Array.from(runEl.getElementsByTagName('*'))) {
    const local = child.localName || child.nodeName.split(':').pop();
    if (SPECIAL_TAGS.includes(local)) return true;
  }
  return false;
};

const getRunStyleKey = (runEl, serializer) => {
  const rPr = Array.from(runEl.childNodes).find(
    (n) => n.nodeType === 1 && (n.localName === 'rPr' || n.nodeName === 'w:rPr')
  );
  if (!rPr) return '';
  return serializer.serializeToString(rPr);
};

const getRunText = (runEl) => {
  const tNodes = Array.from(runEl.getElementsByTagNameNS(WORD_NS, 't'));
  return tNodes.map((t) => t.textContent || '').join('');
};

const setRunTextSafe = (doc, runEl, newText) => {
  const tNodes = Array.from(runEl.getElementsByTagNameNS(WORD_NS, 't'));
  if (tNodes.length > 0) {
    tNodes[0].textContent = newText;
    if (newText.startsWith(' ') || newText.endsWith(' ') || newText.includes('  ')) {
      tNodes[0].setAttributeNS(XML_NS, 'xml:space', 'preserve');
    }
    for (let i = 1; i < tNodes.length; i++) {
      tNodes[i].textContent = '';
    }
  } else if (newText) {
    const t = doc.createElementNS(WORD_NS, 'w:t');
    t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
    t.textContent = newText;
    runEl.appendChild(t);
  }
};

export const transporArquivoDocxLocal = async (file, action, interval) => {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Arquivo .docx inválido (word/document.xml não encontrado).');
  }

  const xmlStr = await docXmlFile.async('string');
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');

  const parseError = xmlDoc.getElementsByTagName('parsererror');
  if (parseError && parseError.length > 0) {
    throw new Error('Falha ao interpretar XML do arquivo .docx.');
  }

  const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS(WORD_NS, 'p'));
  paragraphs.forEach((pEl) => {
    const runs = Array.from(pEl.getElementsByTagNameNS(WORD_NS, 'r'));
    if (runs.length === 0) return;

    const mergedRuns = [];
    let currentRun = runs[0];
    let currentStyle = getRunStyleKey(currentRun, serializer);
    let currentText = getRunText(currentRun);
    let currentSpecial = hasSpecialContent(currentRun);

    for (let i = 1; i < runs.length; i++) {
      const run = runs[i];
      const style = getRunStyleKey(run, serializer);
      const special = hasSpecialContent(run);

      if (style === currentStyle && !special && !currentSpecial && run.parentNode === currentRun.parentNode) {
        currentText += getRunText(run);
        setRunTextSafe(xmlDoc, run, '');
      } else {
        setRunTextSafe(xmlDoc, currentRun, currentText);
        mergedRuns.push(currentRun);
        currentRun = run;
        currentStyle = style;
        currentText = getRunText(run);
        currentSpecial = special;
      }
    }
    setRunTextSafe(xmlDoc, currentRun, currentText);
    mergedRuns.push(currentRun);

    mergedRuns.forEach((run) => {
      const original = getRunText(run);
      if (!original.trim()) return;
      const transposed = processarCifraCompleta(original, action, interval);
      if (transposed !== original) {
        setRunTextSafe(xmlDoc, run, transposed);
      }
    });
  });

  const updatedXml = serializer.serializeToString(xmlDoc);
  zip.file('word/document.xml', updatedXml);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
};
