import {
  addUser,
  CHEMFOX_ORG_ID,
  resetDb,
} from "../features/support/fixtures.js";
import {
  seedSampleType,
  seedTemplate,
  seedTicket,
} from "../features/support/stub/modules/experiment-manager.js";
import { resetStubs } from "../features/support/stub/registry.js";
import { startStubServer } from "../features/support/stub/server.js";

const port = Number(process.env.CHEMFOX_TRIAL_BACKEND_PORT ?? 35684);
await startStubServer(port);
resetDb();
resetStubs();

const staff = addUser({
  name: "Local MCP Test Staff",
  email: "mcp-test-staff@example.test",
  password: "Fixture only",
  role: "admin",
});
const coal = seedSampleType("WĘGIEL", {
  description: "(PN-EN ISO/IEC 17025)",
  visible: false,
  reportForm: false,
});
for (const method of [
  "Wilgoć Analityczna",
  "Popiół",
  "Siarka Całkowita",
  "Ciepło Spalania/Wartość Opałowa",
  "Węgiel Całkowity",
  "Wodór",
  "Azot",
  "Zdolność Spiekania",
  "Chlor",
  "Pobór Próbek",
]) {
  seedTemplate(coal.name, method, { visible: false });
}

const requester = addUser({
  name: "Local MCP Test Requester",
  email: "mcp-test-requester@example.test",
  password: "Fixture only",
});
const referenceMethod = "Oznaczenie referencyjne";
const referenceForm = {
  clientForm: {
    questions: [
      { id: "sample_code", type: "string", label: "Sample code", required: true },
    ],
  },
  labForm: {
    questions: [
      { id: "reading", type: "number", label: "Reference measurement (%)", required: true },
    ],
  },
  calculations: { reference_result: { formula: "values['reading']" } },
};
const ticket = seedTicket({
  name: "Open coal sample fixture",
  requesterUserId: requester.id,
  organizationId: CHEMFOX_ORG_ID,
  sampleTypeName: coal.name,
  stage: "REQUESTED",
  methods: [{ name: "Wilgoć Analityczna" }],
});

const history = process.env.CHEMFOX_TRIAL_HISTORY === "1";
if (history) {
  seedTemplate(coal.name, referenceMethod, {
    visible: false,
    body: referenceForm,
  });
  const completed = seedTicket({
    id: "history-reference",
    name: "Reference coal procedure",
    requesterUserId: requester.id,
    organizationId: CHEMFOX_ORG_ID,
    sampleTypeName: coal.name,
    stage: "COMPLETED",
    sampleAnswers: { client_name: "Fixture Coal Works", client_city: "Kraków" },
    requestedAt: "2025-01-01T09:00:00.000Z",
    methods: [
      {
        name: referenceMethod,
        values: { sample_code: "REF-01", reading: 7.4 },
      },
    ],
  });
  completed.experiments[0]!.context.calculations = {
    reference_result: {
      ...referenceForm.calculations.reference_result,
      result: 7.4,
    },
  };
  const active = seedTicket({
    id: "history-active",
    name: "Active coal readings",
    requesterUserId: requester.id,
    organizationId: CHEMFOX_ORG_ID,
    sampleTypeName: coal.name,
    stage: "IN_PROGRESS",
    methods: [
      {
        name: referenceMethod,
        values: { sample_code: "ACTIVE-01", reading: 6.2 },
      },
    ],
  });
  seedTicket({
    id: "trial-receiving",
    name: "MCP action trial",
    requesterUserId: requester.id,
    organizationId: CHEMFOX_ORG_ID,
    sampleTypeName: coal.name,
    methods: [{ name: referenceMethod }],
  });
  seedTicket({
    id: "trial-published",
    name: "MCP published report trial",
    requesterUserId: requester.id,
    organizationId: CHEMFOX_ORG_ID,
    sampleTypeName: coal.name,
    stage: "CLOSED",
    reportPublished: true,
    methods: [{ name: referenceMethod }],
  });
  for (let i = 0; i < 501; i += 1) {
    seedTicket({
      id: `historical-ticket-${i}`,
      name: `Archived coal sample ${i}`,
      requesterUserId: requester.id,
      organizationId: CHEMFOX_ORG_ID,
      sampleTypeName: coal.name,
      stage: "COMPLETED",
      requestedAt: new Date(Date.UTC(2025, 1, 1, 0, i)).toISOString(),
      methods: [{ name: referenceMethod }],
    });
  }
  console.log(
    JSON.stringify({
      completedId: completed.id,
      activeId: active.id,
      activeExperimentId: active.experiments[0]?.id,
    }),
  );
}

console.log(
  JSON.stringify({ userId: staff.id, sampleId: coal.id, contextId: ticket.id }),
);
