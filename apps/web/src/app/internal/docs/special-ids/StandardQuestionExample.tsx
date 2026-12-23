"use client";

import type { Question } from "@repo/forms";
import { useForm } from "@mantine/form";
import { useTranslations } from "next-intl";

import { QuestionEditor } from "@/components/experiment/builder/QuestionEditor";
import { emptyDraft, type FormDraft } from "@/lib/builder";

const OPTIONS = ["PN-G-04584:2001", "ISO 19579:2006"];

/** The builder's own question editor: a method's `standard` question (header, ID, type, label). */
export function StandardQuestionExample() {
  const t = useTranslations("docs.staff.specialIds.example");
  const question: Question = {
    id: "standard",
    type: "select-string",
    label: t("label"),
    description: t("description"),
    required: true,
    config: {
      default: OPTIONS[0],
      options: OPTIONS.map((value) => ({ label: value, value })),
    },
  } as Question;
  const form = useForm<FormDraft>({
    initialValues: { ...emptyDraft(), clientForm: { name: "", questions: [question] } },
  });
  const noop = () => {};
  return (
    <QuestionEditor
      form={form}
      path="clientForm.questions.0"
      question={form.getValues().clientForm.questions[0]!}
      index={0}
      total={1}
      onMoveUp={noop}
      onMoveDown={noop}
      onRemove={noop}
      special
      brief
    />
  );
}
