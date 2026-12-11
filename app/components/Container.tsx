import { ReactNode } from "react";

export default function Container({
  children,
  className = "",
  maxWidth = "max-w-md",
  id,
  "data-chapter": dataChapter,
}: {
  children: ReactNode;
  className?: string;
  maxWidth?: string;
  id?: string;
  "data-chapter"?: string;
}) {
  return (
    <div id={id} data-chapter={dataChapter} className={`mx-auto w-full ${maxWidth} px-6 ${className}`}>
      {children}
    </div>
  );
}
