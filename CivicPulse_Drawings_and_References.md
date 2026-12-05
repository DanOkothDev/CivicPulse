# CivicPulse drawings, schematics, and references

This document describes the CivicPulse system represented by the project source code. It is a design and implementation overview, not a production deployment drawing. The production county boundary dataset and hosting topology are not specified in this repository.

## 1. System context and logical architecture

```mermaid
flowchart LR
    Resident[Resident]
    Staff[County verifier / authority / admin]
    Browser[Web client]
    API[Flask API]
    Queue[Background job queue]
    Worker[Worker and ML services]
    DB[(PostgreSQL + PostGIS)]
    Media[(Report media storage)]
    Mail[Email service]

    Resident --> Browser
    Staff --> Browser
    Browser <-->|HTTPS / JSON| API
    API -->|read / write reports, users, workflow, analytics| DB
    API -->|store and retrieve media| Media
    API -->|enqueue asynchronous work| Queue
    Queue --> Worker
    Worker -->|classification, duplicate detection, hotspots| DB
    Worker -->|read report image| Media
    API --> Mail
    Worker --> Mail
```

The repository contains a frontend, Flask API, PostgreSQL/PostGIS data models, a job queue/worker path, media storage integration, and ML components. This drawing is logical: it does not prescribe whether any component runs on a separate host or cloud service.

## 2. Civic report submission and handling

```mermaid
flowchart TD
    A[Resident enters issue, category, location, and photo] --> B[Web client submits report to API]
    B --> C{Input valid and authenticated?}
    C -- No --> X[Return validation or authorization error]
    C -- Yes --> D[Resolve report coordinates against county boundaries]
    D --> E{County boundary found?}
    E -- No --> Y[Reject as unresolved_location]
    E -- Yes --> F[Assign county and category-mapped department]
    F --> G[Persist report, location, photo reference, and initial status]
    G --> H[Queue eligible asynchronous work]
    H --> I[AI classification / duplicate analysis / hotspot aggregation]
    G --> J[Verifier reviews report]
    J --> K{Verified?}
    K -- No --> L[Reject or otherwise update status]
    K -- Yes --> M[Assign to county department]
    M --> N[Authority progresses work and records status events]
    N --> O[Resolve issue]
    G --> P[Scoped dashboards and notifications]
    J --> P
    N --> P
```

County assignment comes from the report coordinates using spatial containment; a resident's registered county is not used as a fallback when the point cannot be resolved. The exact status transitions are enforced by the backend workflow implementation. AI suggestions and duplicate analysis are supporting signals; human staff retain the report verification and operational workflow.

## 3. County-aware data model (simplified)

```mermaid
erDiagram
    COUNTY ||--o{ AREA : contains
    COUNTY ||--o{ DEPARTMENT : has
    COUNTY ||--o{ USER : scopes
    COUNTY ||--o{ REPORT : locates
    DEPARTMENT ||--o{ USER : assigned_to
    DEPARTMENT ||--o{ REPORT : routes
    USER ||--o{ REPORT : submits
    CATEGORY ||--o{ REPORT : classifies
    REPORT ||--o{ STATUS_EVENT : tracks
    REPORT ||--o| CLASSIFICATION_FEEDBACK : receives
    REPORT ||--o{ REPORT : duplicate_parent
    REPORT {
      int id PK
      int county_id FK
      int department_id FK
      int category_id FK
      point location
      string status
      int duplicate_of FK
    }
    COUNTY {
      int id PK
      string name
      string code
      geometry boundary
    }
    DEPARTMENT {
      int id PK
      int county_id FK
      string name
    }
    USER {
      int id PK
      int county_id FK
      int department_id FK
      string role
    }
```

This is a selected relationship view, not a complete database schema. `Area` remains a separate spatial concept and can optionally be related to a county. Reports retain a point location and may also refer to an area, county, and department.

## 4. County and role authorization boundary

```mermaid
flowchart LR
    R[Incoming request] --> I[Authenticate user and role]
    I --> S{Role}
    S -- Resident --> RP[Resident-owned and public aggregate operations]
    S -- Verifier --> VC[County-scoped report verification]
    S -- Authority --> AD[County plus assigned department scope]
    S -- Admin --> AC[County-scoped administration; national scope only when configured]
    RP --> Q[Apply scope in API query / operation]
    VC --> Q
    AD --> Q
    AC --> Q
    Q --> DB[(Operational records)]
```

Operational access is constrained by backend role, county, and (for authorities) department checks. Missing county or department scope does not grant broad access. Public resident analytics return aggregate information rather than report coordinates or user-level records.

## 5. Selected publications

These works provide context for citizen issue reporting, crowdsourced maps, workflow categorization, and participation equity. They are related literature, not evidence that CivicPulse reproduces their methods or outcomes.

1. Pak, B., Chua, A., & Vande Moere, A. (2017). "FixMyStreet Brussels: Socio-Demographic Inequality in Crowdsourced Civic Participation." *Journal of Urban Technology*, 24(2), 65-87. [https://doi.org/10.1080/10630732.2016.1270047](https://doi.org/10.1080/10630732.2016.1270047). Examines geographic and demographic differences in use of a civic reporting platform; relevant when interpreting participation and report volume.
2. Matthews, P., Parsons, A., Nyanzu, E., & Rae, A. (2023). "Dog fouling and potholes: understanding the role of coproducing 'citizen sensors' in local governance." *Local Government Studies*, 49(5). [https://doi.org/10.1080/03003930.2022.2116575](https://doi.org/10.1080/03003930.2022.2116575). Studies citizen reporting and variation in reporting across neighborhoods.
3. Pultar, E. et al. (2017). "The Crisis Map of the Czech Republic: the nationwide deployment of an Ushahidi application for disasters." *Disasters*, 41(4), 649-671. [https://doi.org/10.1111/disa.12221](https://doi.org/10.1111/disa.12221). Describes nationwide deployment of a crowdsourced mapping platform and related operational practices.
4. "Design Principles for Information Categorization Quality in Crowdsourced Crisis Mapping Platforms." *MIS Quarterly*, 49(2), 777-804 (2025). [https://doi.org/10.25300/MISQ/2024/16610](https://doi.org/10.25300/MISQ/2024/16610). Relevant to transforming unstructured public submissions into useful categorized records.

## 6. Related patent publications

The following patent documents describe related technical subject matter and are included as references for further review. Their inclusion does not establish patentability, infringement, ownership, validity, or freedom to operate; those require a separate professional search and legal analysis.

1. **US20160343087A1**, "Civic issues platforms on online social networks" (published 2016; granted as US10298535B2). Describes receiving civic issue text, location, and category; classifying and assigning it to a municipal agency; and communicating status changes. [Google Patents record](https://patents.google.com/patent/US20160343087A1/en).
2. **US20110217958A1**, "System and method for reporting civic incidents over mobile data networks" (published 2011). Describes transmitting location-associated civic infrastructure reports and related media to a control entity, with geographic distribution of issue information. [Google Patents record](https://patents.google.com/patent/US20110217958A1/en).
3. **US10999446B1**, "Community reporting system" (granted 2021). Describes receiving geotagged community condition reports, aggregating them by location, and providing alerts and reports. [Google Patents record](https://patents.google.com/patent/US10999446B1/en).

## 7. Implementation notes and limits

- The diagrams summarize the checked-in implementation and omit secondary features and infrastructure details for readability.
- Local fallback county polygons are for development/testing. The repository notes that a production-authoritative Kenya county boundary dataset still needs to be supplied.
- Confirm final report status names and deployment-specific components against the target environment before using these drawings as procurement or deployment specifications.
