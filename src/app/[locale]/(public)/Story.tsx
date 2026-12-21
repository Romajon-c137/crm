"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Check, CircleCheck, ClipboardCheck, Columns3, MessageCircle, UserRound } from "lucide-react";
import { useId, useState } from "react";
import styles from "./Story.module.css";

const scenes = [MessageCircle, Columns3, ClipboardCheck, CircleCheck];

export default function Story({ copy }: { copy: string[][] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const reduceMotion = useReducedMotion();
  const Icon = scenes[active];
  const [, , title, detail, status] = copy[active];

  return (
    <div className={styles.root}>
      <div className={styles.inner}>
        <div className={styles.steps}>
          {copy.map(([question, answer], index) => {
            const selected = index === active;
            return (
              <div className={styles.step} key={question} data-selected={selected}>
                <button
                  className={styles.stepButton}
                  type="button"
                  id={`${id}-step-${index}`}
                  aria-expanded={selected}
                  aria-controls={`${id}-answer-${index}`}
                  onClick={() => setActive(index)}
                >
                  <span className={styles.stepNumber} aria-hidden="true">0{index + 1}</span>
                  <span>{question}</span>
                  <ArrowUpRight className={styles.arrow} size={18} aria-hidden="true" />
                </button>
                <div
                  id={`${id}-answer-${index}`}
                  role="region"
                  aria-labelledby={`${id}-step-${index}`}
                  hidden={!selected}
                >
                  {selected && (
                    <motion.p
                      className={styles.answer}
                      initial={false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduceMotion ? 0 : 0.22 }}
                    >
                      {answer}
                    </motion.p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className={styles.stage} data-scene={active} aria-hidden="true">
          <div className={styles.orbit} />
          <div className={styles.window}>
            <div className={styles.windowBar}>
              <div className={styles.dots}><i /><i /><i /></div>
              <span className={styles.brand}>Deer CRM</span>
            </div>

            <div className={styles.workspace}>
              <div className={styles.rail}>
                {scenes.map((Scene, index) => (
                  <span key={index} data-current={index === active}><Scene size={17} /></span>
                ))}
              </div>
              <div className={styles.preview}>
                <div className={styles.timeline}>
                  {scenes.map((_, index) => (
                    <span key={index} data-reached={index <= active} />
                  ))}
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    className={styles.record}
                    key={active}
                    initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                    transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className={styles.recordHeader}>
                      <span className={styles.sceneIcon}><Icon size={24} /></span>
                      <span className={styles.status}><i />{status}</span>
                    </div>
                    <strong>{title}</strong>
                    <p>{detail}</p>
                    <div className={styles.activity}>
                      <span className={styles.avatar}>
                        {active === scenes.length - 1 ? <Check size={15} /> : <UserRound size={15} />}
                      </span>
                      <i /><i />
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
