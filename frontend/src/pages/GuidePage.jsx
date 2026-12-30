import GuidePlayer from '../components/home/GuidePlayer.jsx';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';

/** A film of the real app for each kind of user. "section" is the chapter to show first, as in #/guide/driver. */
export default function GuidePage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="guide">
      <PageHead title="Video guide">See where to click and what happens. Choose a chapter, or press play and watch them all.</PageHead>
      <section className="band band-light">
        <GuidePlayer key={section} first={section} />
        <p className="small centred">Filmed in the real app with simulated patients. The videos have no sound: the steps explain everything.</p>
      </section>
      <section className="closing">
        <h2>Now try it yourself</h2>
        <a className="cta cta-light" href="#/demo">Open the live simulation</a>
      </section>
    </HomeFrame>
  );
}
