import type { OperatorDetails } from "./types";
import { placeholder } from "./snippets";

/// Who runs HearMe. Every field is a placeholder until a person fills it in;
/// the launch guard refuses live payments while any of them remains one
/// (spec 0005, AC-11).
export const OPERATOR: OperatorDetails = {
  legalName: placeholder(
    "The legal name of the person or business running HearMe",
  ),
  address: placeholder("The registered address of the operator"),
  contactEmail: placeholder("The email address clients can write to"),
  grievanceContact: placeholder(
    "The name and email of the person who handles privacy complaints (DPDP grievance contact)",
  ),
};
