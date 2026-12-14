import type { Portfolio } from "../types";

function field(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

// Copy primitives explicitly so later profile additions cannot expand engine access.
export function buildPortfolioAIContext(input: Partial<Portfolio>): Portfolio {
  const {identity:i,academics:a,career,athletics:s,pillars} = input;
  return {
    identity: {
      id:field(i?.id), fullName:field(i?.fullName), firstName:field(i?.firstName),
      lastName:field(i?.lastName), school:field(i?.school), grade:field(i?.grade),
      state:field(i?.state), graduationYear:field(i?.graduationYear), bio:field(i?.bio),
    },
    academics:{
      weightedGpa:field(a?.weightedGpa), unweightedGpa:field(a?.unweightedGpa),
      satScore:field(a?.satScore), actScore:field(a?.actScore),
      intendedMajor:field(a?.intendedMajor), dreamSchool:field(a?.dreamSchool),
    },
    career:{idealProfession:field(career?.idealProfession)},
    athletics:{sport:field(s?.sport), position:field(s?.position), recruitingStatus:field(s?.recruitingStatus)},
    pillars:Array.isArray(pillars) ? pillars.map(field).filter(Boolean) : [],
  };
}
