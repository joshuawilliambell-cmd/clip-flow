/** "How this works" guide shown at the top of the whiteboard page. */

function Person({ withWriting }: { withWriting: boolean }) {
  return (
    <svg viewBox="0 0 300 230" role="img" className="w-full">
      <title>
        {withWriting
          ? "The finished cover: the whiteboard now says Merry Christmas and the customer's name"
          : "A smiling person holding up a blank whiteboard"}
      </title>
      <rect width="300" height="230" rx="12" fill="#efe6d6" />
      {/* wall art */}
      <rect x="30" y="14" width="46" height="74" fill="#f1e6cf" stroke="#8a5a36" strokeWidth="3" />
      <rect x="127" y="14" width="46" height="74" fill="#f1e6cf" stroke="#8a5a36" strokeWidth="3" />
      <rect x="224" y="14" width="46" height="74" fill="#f1e6cf" stroke="#8a5a36" strokeWidth="3" />
      {/* shirt */}
      <path d="M20 230 C24 170 70 150 110 150 L150 150 C190 150 200 175 200 230 Z" fill="#26324a" />
      {/* head */}
      <ellipse cx="88" cy="105" rx="40" ry="46" fill="#e9b48f" />
      <path d="M48 92 C48 55 72 44 94 46 C118 48 130 66 128 92 C112 76 78 72 48 92 Z" fill="#6a4a30" />
      <circle cx="74" cy="104" r="4" fill="#2b2118" />
      <circle cx="104" cy="104" r="4" fill="#2b2118" />
      <path d="M70 126 Q88 142 108 126" fill="#fff" stroke="#2b2118" strokeWidth="3" strokeLinecap="round" />
      {/* whiteboard */}
      <g transform="rotate(-4 190 150)">
        <rect x="108" y="108" width="170" height="116" rx="8" fill="#2a2a2a" />
        <rect x="116" y="116" width="154" height="100" rx="3" fill="#f7fbff" />
        <rect x="116" y="116" width="10" height="100" fill="#c9ced4" />
        {withWriting ? (
          <g fontFamily="'Permanent Marker', cursive" fill="#1f8a3a" textAnchor="middle">
            <text x="196" y="152" fontSize="20" textLength="128" lengthAdjust="spacingAndGlyphs">Merry Christmas</text>
            <text x="196" y="193" fontSize="28" textLength="50" lengthAdjust="spacingAndGlyphs">Jim</text>
          </g>
        ) : (
          <text x="196" y="170" fontSize="13" fill="#9aa3ad" textAnchor="middle" fontFamily="sans-serif">
            (blank)
          </text>
        )}
      </g>
      {/* hands */}
      <ellipse cx="112" cy="190" rx="14" ry="18" fill="#e9b48f" />
      <ellipse cx="272" cy="170" rx="11" ry="16" fill="#e9b48f" />
    </svg>
  );
}

const STEPS: { title: string; body: string }[] = [
  {
    title: "Record your one video",
    body: "Record a short thank-you video on your phone. This is the only video you have to make. It gets reused for every customer. iPhone videos are fine: the tool converts them for you.",
  },
  {
    title: "Take one photo with a blank board",
    body: "Take a picture of yourself holding up a blank white whiteboard or a plain white sheet of paper. Hold it so the whole board is visible and nothing is covering the front of it. Smile!",
  },
  {
    title: "Upload the video (Step 1 below)",
    body: "Tap “Upload video” and pick your video. Do this first: it can take a minute to get ready, and you can keep working while it does.",
  },
  {
    title: "Upload the photo (Step 2 below)",
    body: "Tap “Upload photo” and pick the picture of you holding the board. Then drag the four yellow dots so each one sits on a corner of the white part of the board. That tells the tool where to write.",
  },
  {
    title: "Type the first names",
    body: "Type one customer's first name per line (or separate them with commas). You will see the writing appear on your board. Click a name to preview it.",
  },
  {
    title: "Make it yours (optional)",
    body: "Pick a marker color, change the writing size, add a Christmas border, or add little drawings like a tree or snowman. Drag and resize the drawings where you want them.",
  },
  {
    title: "Check the sound (Step 3 below)",
    body: "Press play on your video. If you want background music, turn it on and slide the volume until the music stays quietly behind your voice.",
  },
  {
    title: "Choose what to make, then press the button (Step 4 below)",
    body: "Pick videos, thumbnails only (JPEGs, great for a link to a website), or both. The tool builds one file for every name. Each video starts with that person's own whiteboard picture as the thumbnail, then plays your video. Tip: click “Save straight into a folder” first and pick a folder on your computer, and every video is saved right there. Otherwise each video gets its own Download button.",
  },
  {
    title: "Send them",
    body: "Send each customer the video with their name on it. They think it was made just for them, but you only recorded once.",
  },
];

export function WhiteboardGuide() {
  return (
    <details
      className="rounded-[var(--radius-md)] border border-[var(--ink)] bg-white p-4"
    >
      <summary className="cursor-pointer font-display text-lg">
        How this works (click to open)
      </summary>

      <div className="mt-3 space-y-5">
        <p className="text-sm">
          <strong>The idea:</strong> you record <strong>one</strong> thank-you
          video. This tool makes a <strong>different personalized copy</strong>{" "}
          for every customer. Each copy begins with a picture of you holding a
          whiteboard that has <em>their</em> name written on it, so the video
          looks made just for them. The tool writes the names and builds every
          video for you.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <figure className="space-y-1">
            <Person withWriting={false} />
            <figcaption className="text-center text-sm font-semibold">
              1. You take this photo: hold up a blank whiteboard or white paper
            </figcaption>
          </figure>
          <figure className="space-y-1">
            <Person withWriting />
            <figcaption className="text-center text-sm font-semibold">
              2. The tool writes on it for you, once for each name
            </figcaption>
          </figure>
        </div>

        <p className="rounded-[var(--radius-sm)] bg-[var(--panel-soft)] p-3 text-sm">
          <strong>Photo tips:</strong> use good light, keep the board flat and
          facing the camera, and make sure the board has nothing written on it.
          A plain white sheet of paper works just as well as a whiteboard.
        </p>

        <ol className="space-y-2 text-sm">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] font-semibold text-white">
                {i + 1}
              </span>
              <span>
                <strong>{s.title}.</strong> {s.body}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
