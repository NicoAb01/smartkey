import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

// Initialize Express
const app = express();
app.use(express.json());
const PORT = 3000;

// Lazy initialize Gemini client
let aiClient: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key || key === "MY_GEMINI_API_KEY") {
      throw new Error("GEMINI_API_KEY no está configurada o es el marcador de posición.");
    }
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// REST API endpoint
app.post("/api/generate-mnemonic", async (req, res) => {
  const { interest, userPrompt, lengthMode, language = "es", easyType = true } = req.body;
  const isGerman = language === "de";

  try {
    const ai = getGemini();
    
    // Construct instructions based on user inputs
    const complexityDetails = lengthMode === "long" 
      ? "Larga (de 20 a 24 caracteres), muy compleja con mayúsculas, minúsculas, números y guion bajo." 
      : "EXACTAMENTE 12 caracteres totales (ni 11 ni 13, cuenta letra por letra que el string tenga 12 caracteres).";

    const languageRules = isGerman
      ? `IDIOMA DE LA CONTRASEÑA: ALEMÁN OBLIGATORIO.
- Todas las palabras clave dentro de la contraseña deben ser palabras reales y fáciles de recordar en ALEMÁN relacionadas con el tema "${interest}" (ej: Blitz, Kraft, Wagen, Sturm, Adler, Falke, Tor, Sieg, Pokal, Rot, Blau, Helm, Kette, Stern).
- ${easyType ? "NO uses diéresis alemanas ni eszett (ä, ö, ü, ß) para que sea fácil de escribir en cualquier teclado; usa palabras alemanas sin tildes o transcripciones simples (ae, oe, ue, ss)." : "Puedes usar palabras alemanas estándar."}
- La explicación ('explanation') y la frase ('phrase') deben estar en ESPAÑOL, traduciendo claramente qué significa cada palabra alemana para que el usuario la memorice al instante.`
      : `IDIOMA DE LA CONTRASEÑA: Español o términos universales claros del tema "${interest}".`;

    const typingRules = easyType
      ? `ESCRITURA FÁCIL OBLIGATORIA:
- NO uses signos difíciles de teclear ni secuencias caóticas como "H,1;-2.sTew" (prohibido usar comas, punto y coma, guiones medios, puntos, paréntesis, corchetes, signos de pregunta o exclamación mezclados).
- Usa únicamente palabras legibles con mayúscula inicial, números claros y como máximo guion bajo '_' como separador (ej: Blitz_Rot_84, Kraft_V8_240, Ferrari_R_84).`
      : `Puedes combinar mayúsculas, minúsculas, números y símbolos simples.`;

    const systemPrompt = `Eres un experto en ciberseguridad y mnemotecnia. Tu tarea es generar contraseñas memorables y fáciles de teclear basadas en recuerdos de autos, motos, fútbol u otros intereses del usuario.

Criterios clave:
1. ${languageRules}
2. ${typingRules}
3. El nivel de longitud debe ser: ${complexityDetails}
4. Genera exactamente 3 alternativas únicas, variadas y coherentes.`;

    const contents = userPrompt 
      ? `Interés principal: ${interest}. Idioma de palabras clave: ${isGerman ? "Alemán" : "Español"}. Descripción del usuario: "${userPrompt}". Por favor, genera 3 contraseñas mnemotécnicas con sus explicaciones en español.`
      : `Por favor, genera 3 contraseñas mnemotécnicas creativas sobre el tema "${interest}" usando palabras en ${isGerman ? "alemán" : "español"}.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contents,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mnemonicPasswords: {
              type: Type.ARRAY,
              description: "Lista de 3 contraseñas mnemotécnicas para el usuario",
              items: {
                type: Type.OBJECT,
                properties: {
                  password: { type: Type.STRING, description: isGerman ? "La contraseña resultante en alemán (ej: 'Blitz_Rot_84')" : "La contraseña resultante (ej: 'Ferrari_R_84')" },
                  phrase: { type: Type.STRING, description: "La frase o idea original en la que se inspira" },
                  explanation: { type: Type.STRING, description: "Instrucciones claras en español para recordarla (traduciendo palabras alemanas si aplica)" },
                  strength: { type: Type.STRING, description: "Fortaleza estimada de la contraseña" }
                },
                required: ["password", "phrase", "explanation", "strength"]
              }
            }
          },
          required: ["mnemonicPasswords"]
        }
      }
    });

    if (response.text) {
      const data = JSON.parse(response.text.trim());
      res.json(data);
    } else {
      throw new Error("No se obtuvo texto de respuesta de Gemini.");
    }

  } catch (error: any) {
    console.warn("Gemini offline fallback active:", error.message);
    const fallbackPasswords = getLocalFallbacks(interest, userPrompt, lengthMode, language, easyType);
    res.json({
      mnemonicPasswords: fallbackPasswords,
      isFallback: true,
      errorMsg: error.message || "Error de conexión o configuración en Gemini API"
    });
  }
});

// Local lists helper for falling back to offline generation
function getLocalFallbacks(
  interest: string,
  userPrompt: string,
  lengthMode: string,
  language: string = "es",
  easyType: boolean = true
) {
  const lowercaseInterest = (interest || "").toLowerCase();
  const isGerman = language === "de";

  let phraseItems: Array<{ phrase: string, password: string, explanation: string, strength: string }> = [];

  if (isGerman) {
    if (lowercaseInterest.includes("auto") || lowercaseInterest.includes("cars") || lowercaseInterest.includes("vehiculo")) {
      phraseItems = [
        {
          phrase: "Auto deportivo rojo veloz como un rayo ('Blitz' = rayo, 'Rot' = rojo) del 84",
          password: "Blitz_Rot_84",
          explanation: "Usa 'Blitz' (rayo en alemán), guion bajo '_', 'Rot' (rojo) y '84'. Exactamente 12 caracteres fáciles.",
          strength: "Fuerte"
        },
        {
          phrase: "Clásico Porsche 911 alemán ('Wagen' = auto, 'DE' = Alemania)",
          password: "Wagen_911_DE",
          explanation: "Escribe 'Wagen' (auto en alemán), guion bajo, '911', guion bajo y 'DE'.",
          strength: "Fuerte"
        },
        {
          phrase: "Motor V8 con pura fuerza ('Kraft' = fuerza) a 240 km/h",
          password: "Kraft_V8_240",
          explanation: "Combina 'Kraft' (fuerza en alemán), guion bajo, 'V8', guion bajo y '240'.",
          strength: "Fuerte"
        }
      ];
    } else if (lowercaseInterest.includes("moto") || lowercaseInterest.includes("bike")) {
      phraseItems = [
        {
          phrase: "Moto ágil como un halcón ('Falke' = halcón) motor V4 900cc",
          password: "Falke_V4_900",
          explanation: "Escribe 'Falke' (halcón en alemán), guion bajo, 'V4', guion bajo y '900'.",
          strength: "Fuerte"
        },
        {
          phrase: "Casco azul en ruta ('Helm' = casco, 'Blau' = azul) modelo 90",
          password: "Helm_Blau_90",
          explanation: "Combina 'Helm' (casco en alemán), guion bajo, 'Blau' (azul), guion bajo y '90'.",
          strength: "Fuerte"
        },
        {
          phrase: "Moto R1 rugiendo como tormenta ('Sturm' = tormenta) 750cc",
          password: "Sturm_R1_750",
          explanation: "Usa 'Sturm' (tormenta en alemán), guion bajo, 'R1', guion bajo y '750'.",
          strength: "Fuerte"
        }
      ];
    } else if (lowercaseInterest.includes("futbol") || lowercaseInterest.includes("soccer") || lowercaseInterest.includes("pelota")) {
      phraseItems = [
        {
          phrase: "Ataque imparable y gol con la 10 ('Sturm' = ataque, 'Tor' = gol)",
          password: "Sturm_Tor_10",
          explanation: "Combina 'Sturm' (ataque), guion bajo, 'Tor' (gol en alemán), guion bajo y '10'.",
          strength: "Fuerte"
        },
        {
          phrase: "Copa y victoria mundial 2014 ('Pokal' = copa, 'Sieg' = victoria)",
          password: "Pokal_Sieg14",
          explanation: "Escribe 'Pokal' (copa), guion bajo, 'Sieg' (victoria) y '14'.",
          strength: "Fuerte"
        },
        {
          phrase: "Gol del águila en el 86 ('Adler' = águila, 'Tor' = gol)",
          password: "Adler_Tor_86",
          explanation: "Usa 'Adler' (águila en alemán), guion bajo, 'Tor' (gol), guion bajo y '86'.",
          strength: "Fuerte"
        }
      ];
    } else {
      const customWord = userPrompt ? userPrompt.trim().split(" ")[0].replace(/[^a-zA-Z]/g, "").slice(0, 6) : "Stern";
      const clnWord = customWord ? customWord.charAt(0).toUpperCase() + customWord.slice(1).toLowerCase() : "Stern";

      phraseItems = [
        {
          phrase: `Fuerza sobre tu idea '${clnWord}' ('Kraft' = fuerza en alemán)`,
          password: `Kraft_${clnWord}`,
          explanation: `Combina la palabra alemana 'Kraft' (fuerza), guion bajo y tu término '${clnWord}'.`,
          strength: "Fuerte"
        },
        {
          phrase: `Estrella brillante sobre '${clnWord}' ('Stern' = estrella en alemán)`,
          password: `Stern_${clnWord}`,
          explanation: `Usa 'Stern' (estrella en alemán) seguido de '${clnWord}'.`,
          strength: "Fuerte"
        },
        {
          phrase: `Victoria y clave '${clnWord}' ('Sieg' = victoria en alemán)`,
          password: `${clnWord}_Sieg24`,
          explanation: `Une tu palabra '${clnWord}' con 'Sieg' (victoria en alemán) y '24'.`,
          strength: "Fuerte"
        }
      ];
    }
  } else {
    if (lowercaseInterest.includes("auto") || lowercaseInterest.includes("cars") || lowercaseInterest.includes("vehiculo")) {
      phraseItems = [
        {
          phrase: "Ferrari rojo clásico del año 1984",
          password: "Ferrari_R_84",
          explanation: "Escribe 'Ferrari', guion bajo, 'R' de rojo, guion bajo y '84'. Exactamente 12 caracteres cómodos.",
          strength: "Fuerte"
        },
        {
          phrase: "Ford Mustang GT de 1967",
          password: "Mustang_GT67",
          explanation: "Usa 'Mustang', guion bajo y 'GT67'.",
          strength: "Fuerte"
        },
        {
          phrase: "Porsche 911 Turbo en pista",
          password: "Porsche_911T",
          explanation: "Escribe 'Porsche', guion bajo y '911T' (Turbo).",
          strength: "Fuerte"
        }
      ];
    } else if (lowercaseInterest.includes("moto") || lowercaseInterest.includes("bike")) {
      phraseItems = [
        {
          phrase: "Ducati V4 lista para pista 2024",
          password: "Ducati_V4_24",
          explanation: "Escribe 'Ducati', guion bajo, 'V4', guion bajo y '24'.",
          strength: "Fuerte"
        },
        {
          phrase: "Harley Davidson V2 clásica del 90",
          password: "Harley_90_V2",
          explanation: "Usa 'Harley', guion bajo, '90', guion bajo y el motor 'V2'.",
          strength: "Fuerte"
        },
        {
          phrase: "Moto 150cc paseando bajo el sol",
          password: "Moto_150_Sol",
          explanation: "Combina 'Moto', guion bajo, '150', guion bajo y 'Sol'.",
          strength: "Fuerte"
        }
      ];
    } else if (lowercaseInterest.includes("futbol") || lowercaseInterest.includes("soccer") || lowercaseInterest.includes("pelota")) {
      phraseItems = [
        {
          phrase: "El Diez y la Mano de Dios del 86",
          password: "Diez_Dios_86",
          explanation: "Combina 'Diez', guion bajo, 'Dios', guion bajo y '86'.",
          strength: "Fuerte"
        },
        {
          phrase: "Lionel Messi número 10 de Argentina",
          password: "Messi_Arg_10",
          explanation: "Escribe 'Messi', guion bajo, 'Arg', guion bajo y '10'.",
          strength: "Fuerte"
        },
        {
          phrase: "Real Madrid ganando la copa 13",
          password: "Copa_Real_13",
          explanation: "Usa 'Copa', guion bajo, 'Real', guion bajo y '13'.",
          strength: "Fuerte"
        }
      ];
    } else {
      const customWord = userPrompt ? userPrompt.trim().split(" ")[0].replace(/[^a-zA-Z]/g, "").slice(0, 6) : "Clave";
      const clnWord = customWord ? customWord.charAt(0).toUpperCase() + customWord.slice(1).toLowerCase() : "Clave";

      phraseItems = [
        {
          phrase: `Recuerdo seguro sobre '${clnWord}'`,
          password: `Fuerte_${clnWord}`,
          explanation: `Combina 'Fuerte_' y tu término '${clnWord}'.`,
          strength: "Fuerte"
        },
        {
          phrase: `Combinación veloz con '${clnWord}'`,
          password: `${clnWord}_Turbo9`,
          explanation: `Usa tu palabra clave '${clnWord}', guion bajo y 'Turbo9'.`,
          strength: "Fuerte"
        },
        {
          phrase: `Llave brillante de '${clnWord}'`,
          password: `Sol_${clnWord}_24`,
          explanation: `Une 'Sol_', '${clnWord}' y '24'.`,
          strength: "Fuerte"
        }
      ];
    }
  }

  // Adjust complexity details if requested
  if (lengthMode === "long") {
    const suffix = isGerman ? "_Stark2026" : "_Seguro99";
    phraseItems = phraseItems.map(item => {
      return {
        ...item,
        password: item.password + suffix,
        explanation: item.explanation + ` Se añade '${suffix}' para elevar la longitud a grado militar.`
      };
    });
  } else if (!easyType) {
    // Keep clean even if easyType is false
  }

  return phraseItems;
}

// Serve Vite dynamic client in development or static in production
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
