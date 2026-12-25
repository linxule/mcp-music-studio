/** Which instrument a voice's name means. */
import { describe, expect, it } from "vitest";
import { INSTRUMENTS } from "../../src/music-logic.js";
import { programNamed } from "../../src/score/named.js";

describe("a voice called after an instrument", () => {
  it.each([
    ["Vln I", "Violin"], ["Vln. II", "Violin"], ["Violin 2", "Violin"], ["2nd Violin", "Violin"], ["VIOLA", "Viola"], ["Vla", "Viola"], ["Cello", "Cello"], ["Violoncello", "Cello"], ["Vc.", "Cello"],
    ["Double Bass", "Contrabass"], ["Double Basses", "Contrabass"], ["Contrabasses", "Contrabass"], ["Violoncellos", "Cello"], ["Upright Bass", "Acoustic Bass"], ["Bass Trombone", "Trombone"], ["D.B.", "Contrabass"], ["Flöte", "Flute"], ["Fl. 1/2", "Flute"], ["Clarinet in Bb", "Clarinet"], ["Clarinet in B♭ 1", "Clarinet"], ["Horn in F", "French Horn"], ["French Horn", "French Horn"],
    ["Alto Sax", "Alto Sax"], ["Bb Clarinet", "Clarinet"], ["B♭ Clarinet 2", "Clarinet"], ["B-flat Trumpet", "Trumpet"], ["Eb Alto Sax", "Alto Sax"], ["Eb-Alto Saxophone", "Alto Sax"], ["A Clarinet", "Clarinet"], ["Klarinette in B", "Clarinet"], ["F Horn", "French Horn"],
    ["Cor en Fa", "French Horn"], ["Contrabbasso", "Contrabass"], ["1. Geige", "Violin"], ["Flauti", "Flute"], ["Violini I", "Violin"], ["Hörner", "French Horn"], ["Contrebasses", "Contrabass"], ["English Horn", "English Horn"], ["Solo Trumpet", "Trumpet"], ["Trombone III", "Trombone"], ["Horn IV", "French Horn"], ["Violin V", "Violin"], ["First Violin", "Violin"], ["Cello\nII", "Cello"], ["Bass Guitar", "Electric Bass (Finger)"],
  ])("%s is %s", (name, instrument) => expect(programNamed(name)).toBe(INSTRUMENTS[instrument]));

  it.each(["", "Melody", "Bass", "Soprano", "Alto", "Tenor", "Lead", "Voice", "RH", "Piano", "Violin and Cello", "Horn of plenty", "I", "V", "1", "♭", "B", "F", "in F", "Bb", "La", "Fa sol", "A tune", "E Minor", "Do it"])
    ("%j means none in particular", (name) => expect(programNamed(name)).toBeNull());
});
