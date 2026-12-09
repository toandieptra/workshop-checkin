"use client";

import FadeIn from "../FadeIn";
import type { LandingProgram } from "../types";

interface ProgramSectionProps {
  program: LandingProgram;
}

export default function ProgramSection({ program }: ProgramSectionProps) {
  return (
    <section id="program" className="ws-program" aria-labelledby="program-title">
      <div className="ws-container ws-program-inner">
        <FadeIn y={24}>
          <h2 id="program-title" className="ws-h2">{program.heading}</h2>
        </FadeIn>

        <ol className="ws-steps">
          {program.items.map((item, index) => {
            const meta = item.meta?.trim();
            return (
              <li key={`${index}-${item.title}`} className="ws-step">
                <span className="ws-step-num" aria-hidden="true">{index + 1}</span>
                {item.title && <h3 className="ws-step-title">{item.title}</h3>}
                {meta && <p className="ws-step-meta">{meta}</p>}
                {item.description && <p className="ws-step-desc">{item.description}</p>}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
