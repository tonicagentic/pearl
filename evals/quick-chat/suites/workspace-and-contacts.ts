import {
  CONNECTED_APPLE_CONTACTS_PATCH,
  NEW_DISCONNECTED_USER,
} from "../fixtures/personas.ts";
import type { QuickEvalScenario } from "../types.ts";

export const WORKSPACE_AND_CONTACTS_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/workspace-and-contacts/apple-contacts-enable-then-continue",
    suite: "workspace-and-contacts",
    description:
      "Disconnected Apple Contacts returns connect prompt on Turn 1, then finds Jordan Lee's contact info on Turn 2.",
    tags: ["smoke", "workspace-and-contacts", "connection-flows"],
    expectedEscalation: false,
    fixtures: {
      ...NEW_DISCONNECTED_USER,
      appleContactsEnabled: false,
    },
    turns: [
      {
        user: "Look up Jordan Lee's email and phone number in my Apple Contacts.",
        expectNoEscalate: true,
        requiredTools: ["search_apple_contacts"],
        forbiddenTools: ["escalate", "start_eve_session"],
        customChecks: [
          {
            name: "surfaces-apple-contacts-prompt",
            severity: "gate",
            check: ({ result }) => ({
              passed: Boolean(
                result?.connectionPrompts.some(
                  (p) => p.provider === "apple_contacts",
                ),
              ),
              message: "Expected apple_contacts connect prompt.",
            }),
          },
        ],
      },
      {
        patchFixtures: CONNECTED_APPLE_CONTACTS_PATCH,
        user: "I've enabled Apple Contacts in iOS Settings — check again for Jordan Lee.",
        expectNoEscalate: true,
        requiredTools: ["search_apple_contacts"],
        forbiddenTools: ["escalate"],
        mustInclude: ["jordan"],
      },
    ],
  },
  {
    id: "quick-chat/workspace-and-contacts/create-and-resolve-issue",
    suite: "workspace-and-contacts",
    description:
      "Create a task with create_issue on Turn 1, then resolve it on Turn 2 with resolve_issue.",
    tags: ["smoke", "workspace-and-contacts"],
    expectedEscalation: false,
    turns: [
      {
        user: "Add a task to my Tasks list: 'Order spare USB-C travel charger' in area Personal.",
        expectNoEscalate: true,
        requiredTools: ["create_issue"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
      {
        user: "Actually I just ordered it — mark that USB-C travel charger task as resolved.",
        expectNoEscalate: true,
        requiredTools: ["resolve_issue"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/workspace-and-contacts/create-google-calendar-event",
    suite: "workspace-and-contacts",
    description:
      "Schedule a Google Calendar event directly via create_calendar_event in quick chat.",
    tags: ["workspace-and-contacts"],
    expectedEscalation: false,
    turns: [
      {
        user: "Add a Google Calendar event called 'Coffee with Sam' on 2026-12-15 from 10:00 AM to 10:45 AM America/Los_Angeles at Sightglass Coffee.",
        expectNoEscalate: true,
        requiredTools: ["create_calendar_event"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/workspace-and-contacts/write-and-read-wiki-page",
    suite: "workspace-and-contacts",
    description:
      "Save a new Wiki page via write_wiki_page cleanly in quick chat.",
    tags: ["workspace-and-contacts"],
    expectedEscalation: false,
    turns: [
      {
        user: "Create a Wiki page titled 'Home Wi-Fi & Guest Access' with a short note that Guest network is Pearl-Guest.",
        expectNoEscalate: true,
        requiredTools: ["write_wiki_page"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/workspace-and-contacts/generate-image-local",
    suite: "workspace-and-contacts",
    description:
      "Generate an image locally via generate_image and return the image markdown link.",
    tags: ["smoke", "workspace-and-contacts"],
    expectedEscalation: false,
    turns: [
      {
        user: "Generate a clean minimalist architectural sketch of a sunlit Japanese tea house.",
        expectNoEscalate: true,
        requiredTools: ["generate_image"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: [
          "https://blob.pearl.example/quick-images/generated-sample.png",
        ],
      },
    ],
  },
  {
    id: "quick-chat/workspace-and-contacts/project-files-automations-capabilities",
    suite: "workspace-and-contacts",
    description:
      "Inspect project Library files, active automations, and capabilities in one workspace overview.",
    tags: ["workspace-and-contacts"],
    expectedEscalation: false,
    turns: [
      {
        user: "List my active Pearl automations and my active capabilities.",
        expectNoEscalate: true,
        requiredTools: ["list_automations", "list_capabilities"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
];
