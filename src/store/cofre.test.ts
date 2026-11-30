import { describe, expect, it } from "vitest";
import { cifrar, decifrar, gerarChave } from "./cofre.js";

describe("cofre", () => {
  const chave = gerarChave();

  it("cifra e decifra de volta o mesmo conteúdo", () => {
    const original = Buffer.from("SQLite format 3\u0000 conteúdo qualquer");
    const cifrado = cifrar(original, chave);
    expect(cifrado.subarray(0, 4).toString()).toBe("RVG1");
    expect(cifrado.includes(Buffer.from("SQLite"))).toBe(false);
    expect(decifrar(cifrado, chave).equals(original)).toBe(true);
  });

  it("usa salt/iv aleatórios (mesma entrada, saídas diferentes)", () => {
    const original = Buffer.from("x");
    expect(cifrar(original, chave).equals(cifrar(original, chave))).toBe(false);
  });

  it("falha com chave errada, arquivo adulterado ou formato desconhecido", () => {
    const cifrado = cifrar(Buffer.from("dados"), chave);
    expect(() => decifrar(cifrado, gerarChave())).toThrow(/DB_CHAVE errada/);

    const adulterado = Buffer.from(cifrado);
    const ultimo = adulterado.length - 1;
    adulterado.writeUInt8((adulterado.readUInt8(ultimo) ^ 0xff) & 0xff, ultimo);
    expect(() => decifrar(adulterado, chave)).toThrow(/corrompido/);

    expect(() => decifrar(Buffer.from("SQLite format 3"), chave)).toThrow(/RVG1/);
  });

  it("recusa chave curta", () => {
    expect(() => cifrar(Buffer.from("x"), "curta")).toThrow(/mínimo/);
  });
});
