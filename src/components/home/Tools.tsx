import '@/styles/home-a.css';
import { Fragment } from 'react';
import { TOOLS } from './a-data';

/** Channels and tools marquee. The second list is a decorative duplicate for a seamless loop. */
export default function Tools() {
  return (
    <section aria-labelledby="tools-h" className="ha-root ha-tools">
      <h2 id="tools-h" className="ha-tools-h">
        <span className="ha-dash" aria-hidden="true" />
        <span>Channels and tools we work in</span>
      </h2>
      <div className="ha-mq">
        <div className="ha-mq-track">
          <ul className="ha-mq-list">
            {TOOLS.map((tool) => (
              <Fragment key={tool}>
                <li>{tool}</li>
                <li aria-hidden="true" className="ha-mq-sep" />
              </Fragment>
            ))}
          </ul>
          <ul className="ha-mq-list ha-mq-dup" aria-hidden="true">
            {TOOLS.map((tool) => (
              <Fragment key={tool}>
                <li>{tool}</li>
                <li className="ha-mq-sep" />
              </Fragment>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
