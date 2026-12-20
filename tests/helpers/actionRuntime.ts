import * as aiReview from "../../src/convex/aiReview";
import * as documents from "../../src/convex/documents";
import * as reviews from "../../src/convex/reviews";
import type { Handler } from "./fakeConvex";

function handlerOf(fn: unknown): Handler {
  return (fn as { _handler: Handler })._handler;
}

export const actionHandlers: Record<string, Handler> = {
  "reviews:create": handlerOf(reviews.create),
  "reviews:get": handlerOf(reviews.get),
  "reviews:claimPending": handlerOf(reviews.claimPending),
  "reviews:updateStatus": handlerOf(reviews.updateStatus),
  "reviews:complete": handlerOf(reviews.complete),
  "reviews:fail": handlerOf(reviews.fail),
  "reviews:addFinding": handlerOf(reviews.addFinding),
  "reviews:addFindings": handlerOf(reviews.addFindings),
  "reviews:createAgentRuns": handlerOf(reviews.createAgentRuns),
  "reviews:updateAgentRun": handlerOf(reviews.updateAgentRun),
  "reviews:listByUser": handlerOf(reviews.listByUser),
  "documents:createDocument": handlerOf(documents.createDocument),
  "documents:updateDocumentStatus": handlerOf(documents.updateDocumentStatus),
  "documents:storeChunks": handlerOf(documents.storeChunks),
  "documents:reserveAssistantQuery": handlerOf(documents.reserveAssistantQuery),
  "documents:markAssistantQueryAnswered": handlerOf(
    documents.markAssistantQueryAnswered,
  ),
  "documents:listDocuments": handlerOf(documents.listDocuments),
  "documents:getChunks": handlerOf(documents.getChunks),
  "aiReview:run": handlerOf(aiReview.run),
};
