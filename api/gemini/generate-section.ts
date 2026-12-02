import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, Type } from '@google/genai';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-gemini-api-key'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const {
      programName,
      target = 'both',
      objectives = '',
      targetAudience = '',
      customApiKey,
    } = req.body || {};

    if (!programName || typeof programName !== 'string' || !programName.trim()) {
      return res.status(400).json({ error: 'Sila masukkan nama program terlebih dahulu.' });
    }

    const apiKey =
      customApiKey ||
      (req.headers['x-gemini-api-key'] as string) ||
      process.env.GEMINI_API_KEY;

    if (!apiKey || !apiKey.trim()) {
      return res.status(400).json({
        error: 'Kunci API Gemini belum dikonfigurasi. Sila semak Settings > Secrets atau tetapan API.',
      });
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const cleanName = programName.trim();
    const extraContext = [
      targetAudience?.trim() ? `Sasaran: ${targetAudience.trim()}` : '',
      objectives?.trim() ? `Objektif:\n${objectives.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const prompt = `Anda adalah pembantu pengurusan laporan sekolah (One Page Report - OPR) di Malaysia.
Berdasarkan maklumat program berikut:
Nama Program: "${cleanName}"
${extraContext ? extraContext : ''}

Tugas anda:
${
  target === 'impak'
    ? 'Jana bahagian IMPAK program sahaja.'
    : target === 'penambahbaikan'
      ? 'Jana bahagian PENAMBAHBAIKAN program sahaja.'
      : 'Jana bahagian IMPAK dan bahagian PENAMBAHBAIKAN untuk program ini.'
}

Peraturan Wajib:
1. Mesti jana TEPAT 2 poin bernombor sahaja untuk setiap bahagian (bermula dengan "1. " pada baris pertama dan "2. " pada baris kedua). Jangan hasilkan 3 poin atau lebih.
2. Setiap poin mestilah 1 ayat yang ringkas, padat, jelas, dan profesional dalam Bahasa Melayu (maksimum 12-15 patah perkataan setiap poin) supaya muat dalam laporan 1 muka surat A4.
3. Jangan gunakan simbol bullet (- atau *) dan jangan letak sebarang tajuk atau teks pengenalan.`;

    const properties: Record<string, any> = {};
    const required: string[] = [];

    if (target === 'impak' || target === 'both') {
      properties.impak = {
        type: Type.STRING,
        description: 'Tepat 2 poin impak program bernombor 1. dan 2. dipisahkan dengan baris baharu.',
      };
      required.push('impak');
    }

    if (target === 'penambahbaikan' || target === 'both') {
      properties.penambahbaikan = {
        type: Type.STRING,
        description: 'Tepat 2 poin penambahbaikan program bernombor 1. dan 2. dipisahkan dengan baris baharu.',
      };
      required.push('penambahbaikan');
    }

    const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let lastError: any = null;

    for (const modelName of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties,
              required,
            },
          },
        });

        const rawText = response?.text?.trim();
        if (rawText) {
          const parsed = JSON.parse(rawText);
          return res.status(200).json(parsed);
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`Model ${modelName} failed on /api/gemini/generate-section:`, err?.message || err);
      }
    }

    return res.status(502).json({
      error: lastError?.message || 'Gagal menjana kandungan daripada Gemini AI. Sila cuba sebentar lagi.',
    });
  } catch (error: any) {
    console.error('Section generation error:', error);
    return res.status(500).json({
      error: error?.message || 'Ralat pelayan semasa menjana Impak & Penambahbaikan.',
    });
  }
}
