// Words that nobody types in where they stand, with the look of their marks: a column's name, a title or a label inside a drawing.
import { Fragment } from "react";
import { type Piece, readMarks } from "./word-marks.ts";
import { LINK, TAGS } from "./marked-lines.ts";

export const Look = ({ words }: { readonly words: string }) => <Pieces all={readMarks(words)} />;
function Pieces({ all }: { readonly all: readonly Piece[] }) {
  return all.map((one, at) => {
    if (typeof one === "string") return <Fragment key={at}>{one}</Fragment>;
    const Tag = TAGS[one.as];
    return <Tag key={at} className="look" {...(one.as === "link" && { href: one.address, title: one.address, ...LINK })}><Pieces all={one.inside} /></Tag>;
  });
}
