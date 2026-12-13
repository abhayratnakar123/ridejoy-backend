export type FieldType =
  | 'text'
  | 'textarea'
  | 'radio'
  | 'checkbox_group'
  | 'toggle'
  | 'counter'
  | 'select'
  | 'number'
  | 'time'
  | 'media_upload';

export interface FieldOption {
  value: string;
  label: string;
  description?: string;
}

export interface VisibleIf {
  field: string;
  op: 'eq' | 'in' | 'not_in';
  value?: string;
  values?: string[];
}

export interface ListingField {
  key: string;
  storeIn: 'root' | 'amenities' | 'pricing' | 'rules' | 'checkinInstructions' | 'checkoutInstructions';
  type: FieldType;
  label: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  options?: FieldOption[];
  defaultValue?: any;
  visibleIf?: VisibleIf;
  min?: number;
  max?: number;
  unit?: string;
}

export interface ListingSection {
  key: string;
  title: string;
  description?: string;
  visibleIf?: VisibleIf;
  fields: ListingField[];
}

export interface ListingStep {
  key: string;
  title: string;
  description?: string;
  sections: ListingSection[];
}

export interface ListingCategoryConfig {
  category: string;
  label: string;
  description: string;
  steps: ListingStep[];
}

// ─── Shared field blocks ────────────────────────────────────────────────────

const TRAILER_LENGTH_OPTIONS: FieldOption[] = [
  { value: '25', label: '25ft' },
  { value: '30', label: '30ft' },
  { value: '35', label: '35ft' },
  { value: '40', label: '40ft' },
  { value: '45', label: '45ft' },
  { value: '50', label: '50ft+' },
];

const PARKING_TYPE_OPTIONS: FieldOption[] = [
  { value: 'pull_through', label: 'Pull through' },
  { value: 'back_in', label: 'Back-in' },
  { value: 'both', label: 'Both' },
];

const AVAILABILITY_OPTIONS: FieldOption[] = [
  { value: 'always_available', label: 'Always available', description: 'Open for bookings year-round with no restrictions' },
  { value: 'seasonally_available', label: 'Seasonally available', description: 'Specify a start and end date for each year (e.g., Summer only)' },
  { value: 'select_dates', label: 'Select Dates', description: 'Pick specific dates on the calendar manually' },
  { value: 'always_except', label: 'Always available EXCEPT...', description: 'Available always except for specific blackout dates' },
  { value: 'seasonally_except', label: 'Seasonally available EXCEPT...', description: 'Specify seasonal range and individual blackout dates' },
];

const ACCESSIBILITY_STEP: ListingStep = {
  key: 'accessibility',
  title: 'Accessibility',
  sections: [
    {
      key: 'accessibility_features',
      title: 'Accessibility Features',
      fields: [
        { key: 'stepFreeEntrance', storeIn: 'amenities', type: 'toggle', label: 'Step-free entrance' },
        { key: 'wideEntrance', storeIn: 'amenities', type: 'toggle', label: 'Wide entrance' },
        { key: 'wheelchairAccessible', storeIn: 'amenities', type: 'toggle', label: 'Wheelchair Accessible' },
        { key: 'accessibleParking', storeIn: 'amenities', type: 'toggle', label: 'Accessible Parking' },
        { key: 'accessibleBathroom', storeIn: 'amenities', type: 'toggle', label: 'Accessible Bathroom' },
        { key: 'wellLit', storeIn: 'amenities', type: 'toggle', label: 'Well Lit' },
        { key: 'rampAccess', storeIn: 'amenities', type: 'toggle', label: 'Ramp Access' },
        { key: 'rollInShower', storeIn: 'amenities', type: 'toggle', label: 'Roll-in Shower' },
        { key: 'grabBars', storeIn: 'amenities', type: 'toggle', label: 'Grab Bars' },
      ],
    },
    {
      key: 'infant_accessibility',
      title: 'Infant Accessibility',
      visibleIf: { field: 'listingCategory', op: 'not_in', values: ['horse_accommodation'] },
      fields: [
        { key: 'babyCrib', storeIn: 'amenities', type: 'toggle', label: 'Baby crib' },
        { key: 'highChair', storeIn: 'amenities', type: 'toggle', label: 'High chair' },
        { key: 'playpen', storeIn: 'amenities', type: 'toggle', label: 'Playpen' },
      ],
    },
    {
      key: 'pet_accessibility',
      title: 'Pet Accessibility',
      fields: [
        { key: 'petFoodWaterBowls', storeIn: 'amenities', type: 'toggle', label: 'Food and Water bowls' },
        { key: 'litterbox', storeIn: 'amenities', type: 'toggle', label: 'Litterbox' },
        { key: 'assistanceAvailable', storeIn: 'amenities', type: 'toggle', label: 'Assistance Available Upon Request' },
      ],
    },
  ],
};

const PRICING_AVAILABILITY_STEP = (label: string): ListingStep => ({
  key: 'pricing_availability',
  title: 'Pricing and availability',
  description: `When can ${label} book this listing?`,
  sections: [
    {
      key: 'availability_type',
      title: 'Availability',
      fields: [
        {
          key: 'availabilityType',
          storeIn: 'root',
          type: 'radio',
          label: 'Availability type',
          required: true,
          defaultValue: 'always_available',
          options: AVAILABILITY_OPTIONS,
        },
      ],
    },
  ],
});

const RULES_QUICK_RULES_FIELDS: ListingField[] = [
  { key: 'noSmoking', storeIn: 'rules', type: 'toggle', label: 'No smoking', defaultValue: true },
  { key: 'noAlcohol', storeIn: 'rules', type: 'toggle', label: 'No alcohol', defaultValue: false },
  { key: 'quietHours', storeIn: 'rules', type: 'toggle', label: 'Quiet hours', defaultValue: true },
  { key: 'quietHoursStart', storeIn: 'rules', type: 'time', label: 'Quiet hours start', defaultValue: '22:00', visibleIf: { field: 'quietHours', op: 'eq', value: 'true' } },
  { key: 'quietHoursEnd', storeIn: 'rules', type: 'time', label: 'Quiet hours end', defaultValue: '07:00', visibleIf: { field: 'quietHours', op: 'eq', value: 'true' } },
  { key: 'noPetsInSpace', storeIn: 'rules', type: 'toggle', label: 'No pets in this space' },
  { key: 'noHandGrazing', storeIn: 'rules', type: 'toggle', label: 'No hand grazing', defaultValue: true },
  { key: 'noOpenFlames', storeIn: 'rules', type: 'toggle', label: 'No open flames', defaultValue: true },
  { key: 'noParkingOnGrass', storeIn: 'rules', type: 'toggle', label: 'No parking on grass' },
  { key: 'campfiresDesignatedOnly', storeIn: 'rules', type: 'toggle', label: 'Campfires in designated areas only' },
  { key: 'informHostBeforeHeadingOut', storeIn: 'rules', type: 'toggle', label: 'Inform host before heading out', defaultValue: true },
  { key: 'noRidingAfterDark', storeIn: 'rules', type: 'toggle', label: 'No riding after dark', defaultValue: true },
  { key: 'parkInAssignedAreasOnly', storeIn: 'rules', type: 'toggle', label: 'Park in assigned areas only', defaultValue: true },
  // { key: 'noAdditionalGuests', storeIn: 'rules', type: 'toggle', label: 'No additional guests without approval' },
  { key: 'followCheckoutInstructions', storeIn: 'rules', type: 'toggle', label: 'Follow specific checkout instructions', defaultValue: true },
];

const CANCELLATION_POLICY_FIELDS: ListingField[] = [
  /*
   * Writes to the typed `properties.cancellation_preset` column, NOT to
   * `rules`. Two reasons, both load-bearing:
   *
   *   1. `PropertiesService.update` replaces `rules` wholesale, so a PATCH that
   *      omits this key used to drop the listing's policy silently.
   *   2. It is optional and has no default on purpose. A listing inherits the
   *      host's account-wide default at creation; a `required` field with
   *      `defaultValue: 'flexible'` meant a host who never opened this step
   *      overrode their own default the moment they saved.
   *
   * Leaving it blank means "keep inheriting". Setting it is a deliberate
   * per-listing override.
   */
  {
    key: 'cancellationPreset',
    storeIn: 'root',
    type: 'radio',
    label: 'Cancellation Policy',
    description:
      'Leave unset to use your account default. Choosing one here overrides it for this listing only.',
    options: [
      { value: 'flexible', label: 'Flexible', description: 'Full refund up to 24 hours before arrival' },
      { value: 'moderate', label: 'Moderate', description: 'Full refund up to 5 days before arrival' },
      { value: 'strict', label: 'Strict', description: 'Full refund up to 14 days before arrival' },
    ],
  },
  { key: 'nonRefundableDeposit', storeIn: 'rules', type: 'toggle', label: 'Non-refundable deposit required for this listing' },
  {
    key: 'nonRefundableDepositAmount',
    storeIn: 'rules',
    type: 'number',
    label: 'Non-refundable deposit amount',
    unit: '$',
    visibleIf: { field: 'nonRefundableDeposit', op: 'eq', value: 'true' },
  },
];

const CHECKIN_STEP: ListingStep = {
  key: 'checkin_checkout',
  title: 'Arrival and Check Out Instructions',
  sections: [
    {
      key: 'arrival',
      title: 'Arrival',
      description: 'Help guests arrive safely',
      fields: [
        {
          key: 'arrivalType',
          storeIn: 'checkinInstructions',
          type: 'radio',
          label: 'When can guests arrive?',
          required: true,
          defaultValue: 'flexible',
          options: [
            { value: 'flexible', label: 'Flexible' },
            { value: 'after', label: 'After' },
            { value: 'between', label: 'Between' },
          ],
        },
        { key: 'arrivalAfterTime', storeIn: 'checkinInstructions', type: 'time', label: 'Arrive after', visibleIf: { field: 'arrivalType', op: 'eq', value: 'after' } },
        { key: 'arrivalBetweenStart', storeIn: 'checkinInstructions', type: 'time', label: 'Arrive between (start)', visibleIf: { field: 'arrivalType', op: 'eq', value: 'between' } },
        { key: 'arrivalBetweenEnd', storeIn: 'checkinInstructions', type: 'time', label: 'Arrive between (end)', visibleIf: { field: 'arrivalType', op: 'eq', value: 'between' } },
        {
          key: 'entryMethod',
          storeIn: 'checkinInstructions',
          type: 'radio',
          label: 'How should guests enter the property?',
          options: [
            { value: 'meet_host', label: 'Meet host' },
            { value: 'entry_code', label: 'Entry Code' },
            { value: 'written_instructions', label: 'See written instructions' },
          ],
        },
        { key: 'entryCode', storeIn: 'checkinInstructions', type: 'text', label: 'Entry code', visibleIf: { field: 'entryMethod', op: 'eq', value: 'entry_code' } },
        { key: 'arrivalAdditionalInstructions', storeIn: 'checkinInstructions', type: 'textarea', label: 'Additional Instructions', placeholder: 'e.g. Park in the driveway on the left, the gravel area is for trailers...' },
      ],
    },
    {
      key: 'checkout',
      title: 'Checkout',
      description: 'Help guests leave the right way',
      fields: [
        {
          key: 'checkoutType',
          storeIn: 'checkoutInstructions',
          type: 'radio',
          label: 'Checkout time',
          defaultValue: 'flexible',
          options: [
            { value: 'flexible', label: 'Flexible' },
            { value: 'must_checkout_by', label: 'Must checkout by' },
          ],
        },
        { key: 'checkoutByTime', storeIn: 'checkoutInstructions', type: 'time', label: 'Checkout by', visibleIf: { field: 'checkoutType', op: 'eq', value: 'must_checkout_by' } },
        {
          key: 'trashInstruction',
          storeIn: 'checkoutInstructions',
          type: 'radio',
          label: 'Trash',
          options: [
            { value: 'pack_it_out', label: 'Pack it out' },
            { value: 'put_in_dumpster', label: 'Put in dumpster' },
            // { value: 'describe_dumpster', label: 'Describe where to find dumpster' },
          ],
        },
        {
          key: 'kitchenInstruction',
          storeIn: 'checkoutInstructions',
          type: 'radio',
          label: 'Kitchen',
          visibleIf: { field: 'listingCategory', op: 'not_in', values: ['horse_accommodation'] },
          options: [
            { value: 'wash_dishes', label: 'Wash dishes' },
            { value: 'load_dishwasher', label: 'Load dishwasher' },
            { value: 'remove_food', label: 'Remove food' },
          ],
        },
        {
          key: 'linensInstruction',
          storeIn: 'checkoutInstructions',
          type: 'radio',
          label: 'Linens',
          visibleIf: { field: 'listingCategory', op: 'not_in', values: ['horse_accommodation'] },
          options: [
            { value: 'strip_beds', label: 'Strip beds' },
            { value: 'place_on_floor', label: 'Place dirty linens on floor in bathroom' },
          ],
        },
        {
          key: 'utilitiesInstruction',
          storeIn: 'checkoutInstructions',
          type: 'checkbox_group',
          label: 'Utilities',
          options: [
            { value: 'turn_off_lights', label: 'Turn off lights' },
            { value: 'turn_off_heat_ac', label: 'Turn off heat/AC' },
            { value: 'close_doors_windows', label: 'Ensure doors and windows are closed' },
          ],
        },
        {
          key: 'securityInstruction',
          storeIn: 'checkoutInstructions',
          type: 'checkbox_group',
          label: 'Safety and Security',
          options: [
            { value: 'lock_doors', label: 'Lock doors' },
            { value: 'leave_key', label: 'Leave key in specific area' },
            { value: 'message_host', label: 'Message host when leaving' },
            { value: 'extinguish_fires', label: 'Ensure all fires are extinguished with water' },
            { value: 'no_burning_embers', label: 'Ensure no burning embers are left behind' },
          ],
        },
      ],
    },
    {
      key: 'checkout_horse',
      title: 'Horse Spaces',
      visibleIf: { field: 'listingCategory', op: 'in', values: ['horse_accommodation', 'combined'] },
      fields: [
        {
          key: 'horseSpaceInstruction',
          storeIn: 'checkoutInstructions',
          type: 'radio',
          label: 'Horse space checkout',
          options: [
            { value: 'strip_stalls', label: 'Strip stalls' },
            { value: 'remove_hay', label: 'Remove hay' },
            { value: 'empty_water', label: 'Empty water' },
            { value: 'close_gates', label: 'Close gates/doors' },
            { value: 'leave_as_is', label: 'Leave as is' },
            { value: 'return_equipment', label: 'Return equipment where found' },
            { value: 'other', label: 'Other — describe stall duty' },
          ],
        },
      ],
    },
    {
      key: 'checkout_rv',
      title: 'RV Hookups/Trailer Sites',
      visibleIf: { field: 'listingSubType', op: 'in', values: ['rv_trailer', 'dry_camping'] },
      fields: [
        {
          key: 'rvSiteInstruction',
          storeIn: 'checkoutInstructions',
          type: 'checkbox_group',
          label: 'RV/Trailer site checkout',
          options: [
            { value: 'disconnect_electric', label: 'Disconnect electric' },
            { value: 'disconnect_water', label: 'Disconnect water' },
            { value: 'disconnect_sewer', label: 'Disconnect sewer' },
            { value: 'staff_will_assist', label: 'Staff will assist' },
            { value: 'ensure_site_clean', label: 'Ensure site is clean' },
            { value: 'leveling_blocks', label: 'Leveling blocks' },
            { value: 'return_where_found', label: 'Return where found' },
          ],
        },
      ],
    },
    {
      key: 'checkout_final',
      title: 'Final steps',
      fields: [
        { key: 'dumpsterLocation', storeIn: 'checkoutInstructions', type: 'textarea', label: 'Describe where to find dumpster', placeholder: 'Write here...' },
        { key: 'finalSteps', storeIn: 'checkoutInstructions', type: 'textarea', label: 'Final steps before departure', placeholder: 'e.g. Please leave the keys on the kitchen counter and lock the front door...' },
      ],
    },
  ],
};

// ─── Shared amenity sections ──────────────────────────────────────────────────

const SAFETY_SECTION: ListingSection = {
  key: 'safety',
  title: 'Safety',
  fields: [
    { key: 'smokeDetectors', storeIn: 'amenities', type: 'toggle', label: 'Smoke Detectors' },
    { key: 'coDetectors', storeIn: 'amenities', type: 'toggle', label: 'Carbon monoxide detectors' },
    { key: 'fireExtinguisher', storeIn: 'amenities', type: 'toggle', label: 'Fire Extinguisher' },
    { key: 'securitySystem', storeIn: 'amenities', type: 'toggle', label: 'Home security system' },
    { key: 'outdoorCameras', storeIn: 'amenities', type: 'toggle', label: 'Outdoor Cameras' },
    { key: 'smartLocks', storeIn: 'amenities', type: 'toggle', label: 'Smart Locks' },
  ],
};

const UNIQUE_FEATURES_SECTION: ListingSection = {
  key: 'unique_features',
  title: 'Unique Property Features',
  fields: [
    { key: 'swimmingPool', storeIn: 'amenities', type: 'toggle', label: 'Swimming Pool' },
    { key: 'hotTub', storeIn: 'amenities', type: 'toggle', label: 'Hot Tub' },
    { key: 'barbecueArea', storeIn: 'amenities', type: 'toggle', label: 'Barbecue Area' },
    { key: 'patioFurniture', storeIn: 'amenities', type: 'toggle', label: 'Patio Furniture' },
    { key: 'childrensPlayground', storeIn: 'amenities', type: 'toggle', label: "Children's Playground" },
    { key: 'fireplace', storeIn: 'amenities', type: 'toggle', label: 'Fireplace' },
    { key: 'campfireArea', storeIn: 'amenities', type: 'toggle', label: 'Campfire Area' },
    { key: 'arcadeGames', storeIn: 'amenities', type: 'toggle', label: 'Arcade or Tabletop Games', description: 'ie: foosball or airhockey' },
    { key: 'homeOffice', storeIn: 'amenities', type: 'toggle', label: 'Home Office' },
    { key: 'other', storeIn: 'amenities', type: 'toggle', label: 'Other' },
  ],
};

const HORSE_AMENITIES_SECTION: ListingSection = {
  key: 'horse_amenities',
  title: 'Horse Amenities',
  fields: [
    { key: 'boxStalls', storeIn: 'amenities', type: 'toggle', label: 'Box stalls' },
    { key: 'tieStalls', storeIn: 'amenities', type: 'toggle', label: 'Tie stalls' },
    { key: 'pasture', storeIn: 'amenities', type: 'toggle', label: 'Pasture' },
    { key: 'stallWithRun', storeIn: 'amenities', type: 'toggle', label: 'Stall with run' },
  ],
};

const HORSE_CARE_SECTION: ListingSection = {
  key: 'horse_care',
  title: 'Care',
  fields: [
    { key: 'waterAvailable', storeIn: 'amenities', type: 'toggle', label: 'Water available' },
    { key: 'feedAvailableForPurchase', storeIn: 'amenities', type: 'toggle', label: 'Feed available for purchase' },
    { key: 'shavingsIncluded', storeIn: 'amenities', type: 'toggle', label: 'Shavings included' },
    { key: 'shavingsForPurchase', storeIn: 'amenities', type: 'toggle', label: 'Shavings available for purchase' },
    { key: 'blanketingService', storeIn: 'amenities', type: 'toggle', label: 'Blanketing service' },
    { key: 'muckingService', storeIn: 'amenities', type: 'toggle', label: 'Mucking service' },
  ],
};

// Horse layover Care: free/included items only. Paid services (shavings, feed,
// blanketing, mucking) live in the Add-On Services pricing step — kept here to
// avoid asking the same service twice in the horse-only flow.
const HORSE_CARE_LAYOVER_SECTION: ListingSection = {
  key: 'horse_care',
  title: 'Care',
  fields: [
    { key: 'waterAvailable', storeIn: 'amenities', type: 'toggle', label: 'Water available' },
    { key: 'shavingsIncluded', storeIn: 'amenities', type: 'toggle', label: 'Shavings included' },
  ],
};

const LODGING_AMENITIES_SECTION: ListingSection = {
  key: 'lodging_amenities',
  title: 'Lodging Amenities',
  fields: [
    { key: 'mealsIncluded', storeIn: 'amenities', type: 'toggle', label: 'Meals provided/Included' },
    { key: 'alcoholPermitted', storeIn: 'amenities', type: 'toggle', label: 'Alcohol Permitted' },
    { key: 'hotWater', storeIn: 'amenities', type: 'toggle', label: 'Hot water' },
    { key: 'centralHeating', storeIn: 'amenities', type: 'toggle', label: 'Central heating' },
    { key: 'centralAC', storeIn: 'amenities', type: 'toggle', label: 'Central AC' },
    { key: 'smartThermostat', storeIn: 'amenities', type: 'toggle', label: 'Smart Thermostat' },
    { key: 'wifi', storeIn: 'amenities', type: 'toggle', label: 'Wifi' },
    { key: 'washer', storeIn: 'amenities', type: 'toggle', label: 'Washer' },
    { key: 'dryer', storeIn: 'amenities', type: 'toggle', label: 'Dryer' },
    { key: 'bedLinensProvided', storeIn: 'amenities', type: 'toggle', label: 'Bed Linens Provided' },
  ],
};

const KITCHEN_SECTION: ListingSection = {
  key: 'kitchen',
  title: 'Kitchen/kitchenette',
  fields: [
    { key: 'fridge', storeIn: 'amenities', type: 'toggle', label: 'Fridge' },
    { key: 'freezer', storeIn: 'amenities', type: 'toggle', label: 'Freezer' },
    { key: 'microwave', storeIn: 'amenities', type: 'toggle', label: 'Microwave' },
    { key: 'coffeeMachine', storeIn: 'amenities', type: 'toggle', label: 'Coffee Machine' },
    { key: 'utensils', storeIn: 'amenities', type: 'toggle', label: 'Utensils' },
    { key: 'dishes', storeIn: 'amenities', type: 'toggle', label: 'Dishes' },
    { key: 'basicSpices', storeIn: 'amenities', type: 'toggle', label: 'Basic Spices', description: 'like salt, pepper, ketchup, cooking oil' },
  ],
};

const BATHROOM_SECTION: ListingSection = {
  key: 'bathroom',
  title: 'Bathroom',
  fields: [
    { key: 'shower', storeIn: 'amenities', type: 'toggle', label: 'Shower' },
    { key: 'tub', storeIn: 'amenities', type: 'toggle', label: 'Tub' },
    { key: 'shampooConditioner', storeIn: 'amenities', type: 'toggle', label: 'Shampoo and Conditioner' },
    { key: 'soap', storeIn: 'amenities', type: 'toggle', label: 'Soap' },
    { key: 'bathTowels', storeIn: 'amenities', type: 'toggle', label: 'Bath towels' },
    { key: 'hairdryer', storeIn: 'amenities', type: 'toggle', label: 'Hairdryer' },
    { key: 'bathmat', storeIn: 'amenities', type: 'toggle', label: 'Bathmat' },
  ],
};

const ENTERTAINMENT_SECTION: ListingSection = {
  key: 'entertainment',
  title: 'Entertainment',
  fields: [
    { key: 'boardgames', storeIn: 'amenities', type: 'toggle', label: 'Boardgames' },
    { key: 'tv', storeIn: 'amenities', type: 'toggle', label: 'TV' },
    { key: 'localAttractions', storeIn: 'amenities', type: 'toggle', label: 'List of local attractions' },
  ],
};

const EXPERIENCE_GUEST_SECTION: ListingSection = {
  key: 'experience_guests',
  title: 'Guests',
  fields: [
    {
      key: 'suggestedRiderLevel',
      storeIn: 'amenities',
      type: 'checkbox_group',
      label: 'Suggested rider level',
      description: '(beginner, independent, confident, professional)',
      options: [
        { value: 'beginner', label: 'Beginner' },
        { value: 'independent', label: 'Independent' },
        { value: 'confident', label: 'Confident' },
        { value: 'professional', label: 'Professional' },
      ],
    },
    { key: 'beginnerFriendly', storeIn: 'amenities', type: 'toggle', label: 'Beginner friendly' },
    { key: 'familyFriendly', storeIn: 'amenities', type: 'toggle', label: 'Family friendly' },
    { key: 'minimumAgeEnabled', storeIn: 'amenities', type: 'toggle', label: 'Minimum age of rider' },
    {
      key: 'minimumAge',
      storeIn: 'amenities',
      type: 'select',
      label: 'Minimum age',
      unit: 'years',
      visibleIf: { field: 'minimumAgeEnabled', op: 'eq', value: 'true' },
      options: [
        { value: '5', label: '5 years' }, { value: '6', label: '6 years' }, { value: '7', label: '7 years' },
        { value: '8', label: '8 years' }, { value: '10', label: '10 years' }, { value: '12', label: '12 years' },
        { value: '14', label: '14 years' }, { value: '16', label: '16 years' }, { value: '18', label: '18 years' },
      ],
    },
    { key: 'weightLimitEnabled', storeIn: 'amenities', type: 'toggle', label: 'Weight limit' },
    { key: 'maximumWeightLbs', storeIn: 'amenities', type: 'number', label: 'Maximum weight limit (LBS)', unit: 'lbs', visibleIf: { field: 'weightLimitEnabled', op: 'eq', value: 'true' } },
    { key: 'spectatorArea', storeIn: 'amenities', type: 'toggle', label: 'Spectator area' },
    { key: 'unmountedActivities', storeIn: 'amenities', type: 'toggle', label: 'Unmounted activities' },
  ],
};

// ─── GUEST LISTING config ─────────────────────────────────────────────────────

export const GUEST_LISTING_CONFIG: ListingCategoryConfig = {
  category: 'guest_listing',
  label: 'Guest or traveler listing',
  description: 'Lodging, RV sites, camping, or riding experiences where you describe where people stay or visit.',
  steps: [
    {
      key: 'basic_info',
      title: 'Add Listing',
      sections: [
        {
          key: 'listing_name',
          title: 'Name of the Listing',
          description: 'What guests will see when booking',
          fields: [
            { key: 'title', storeIn: 'root', type: 'text', label: 'Name of the Listing', placeholder: 'Enter', required: true },
          ],
        },
        {
          key: 'listing_sub_type',
          title: 'What best describes the listing?',
          fields: [
            {
              key: 'listingSubType',
              storeIn: 'root',
              type: 'radio',
              label: 'Listing type',
              required: true,
              options: [
                { value: 'entire_house', label: 'Entire House or lodge', description: 'A private residence or lodge with full utilities for guests.' },
                { value: 'private_cabin', label: 'Private cabin or bunk house', description: 'Primitive or rustic space with limited or no utilities.' },
                { value: 'rv_trailer', label: 'RV/Trailer', description: 'My space can accommodate a large RV or trailer 25ft or longer.' },
                { value: 'dry_camping', label: 'Dry camping/Boondocking', description: 'Self-contained stays without hookups or lodging.' },
                { value: 'single_day_experience', label: 'Single day experience', description: 'Day-use activities or amenities without overnight lodging.' },
                { value: 'multi_day_experience', label: 'Multi-day experience with lodging', description: 'Multi-night stays with guest lodging included.' },
              ],
            },
          ],
        },
        {
          key: 'capacity',
          title: 'Who can this listing accommodate?',
          fields: [
            { key: 'guestCapacity', storeIn: 'root', type: 'counter', label: 'Guest Capacity', min: 1, defaultValue: 2, description: 'Total guests across the whole listing, all units combined.' },
            { key: 'minGuestCapacity', storeIn: 'root', type: 'counter', label: 'Minimum guests per booking', description: 'Optional — 0 means no minimum. Bookings for fewer guests than this are rejected.', min: 0, defaultValue: 0 },
            { key: 'unitsTotal', storeIn: 'root', type: 'counter', label: 'How many can be booked at the same time?', description: 'Separate rooms, cabins or sites guests can book independently. Leave at 1 to rent the whole place to one guest at a time — above 1, your nightly price is charged per unit.', min: 1, defaultValue: 1 },
            { key: 'guestsPerUnit', storeIn: 'root', type: 'counter', label: 'Maximum guests in one unit', description: 'Optional — 0 means no limit. Only useful when more than one unit can be booked at a time.', min: 0, defaultValue: 0 },
            { key: 'bedrooms', storeIn: 'root', type: 'counter', label: 'Bedrooms', min: 0, defaultValue: 1, visibleIf: { field: 'listingSubType', op: 'not_in', values: ['dry_camping', 'single_day_experience'] } },
            { key: 'bathrooms', storeIn: 'root', type: 'counter', label: 'Bathrooms', min: 0, defaultValue: 1, visibleIf: { field: 'listingSubType', op: 'not_in', values: ['dry_camping', 'single_day_experience'] } },
            { key: 'numberOfRigs', storeIn: 'root', type: 'counter', label: 'Number of rigs', min: 0, defaultValue: 1, visibleIf: { field: 'listingSubType', op: 'in', values: ['rv_trailer', 'dry_camping'] } },
            { key: 'maxTrailerLength', storeIn: 'root', type: 'select', label: 'Maximum trailer length', unit: 'ft', defaultValue: '35', options: TRAILER_LENGTH_OPTIONS, visibleIf: { field: 'listingSubType', op: 'in', values: ['rv_trailer', 'dry_camping'] } },
          ],
        },
        {
          key: 'parking_and_horses',
          title: 'Parking',
          fields: [
            { key: 'parkingType', storeIn: 'root', type: 'radio', label: 'Parking Type', options: PARKING_TYPE_OPTIONS },
            { key: 'numberOfHorses', storeIn: 'root', type: 'counter', label: 'Number of horses', min: 0, defaultValue: 2, visibleIf: { field: 'listingSubType', op: 'not_in', values: ['entire_house', 'private_cabin'] } },
            { key: 'numberOfStalls', storeIn: 'root', type: 'counter', label: 'Number of stalls', min: 0, defaultValue: 2, visibleIf: { field: 'listingSubType', op: 'not_in', values: ['entire_house', 'private_cabin'] } },
            { key: 'numberOfPaddocks', storeIn: 'root', type: 'counter', label: 'Number of paddocks', min: 0, defaultValue: 0, visibleIf: { field: 'listingSubType', op: 'not_in', values: ['entire_house', 'private_cabin'] } },
          ],
        },
        {
          key: 'privacy',
          title: 'Is this a private or shared space?',
          fields: [
            {
              key: 'privacyMode',
              storeIn: 'root',
              type: 'radio',
              label: 'Privacy type',
              required: true,
              options: [
                { value: 'completely_private', label: 'Completely private', description: 'Guests have the whole place to themselves.' },
                { value: 'shared_with_host', label: 'Shared with host', description: 'Guests stay in a private room; host is on-site.' },
                { value: 'shared_with_other_guests', label: 'Shared with other guests', description: 'Common areas are shared with other guests.' },
              ],
            },
          ],
        },
      ],
    },
    {
      key: 'description_amenities',
      title: 'Tell guests about the place',
      description: 'Describe the sleeping spaces, bathrooms, kitchen or food options, views, and the atmosphere.',
      sections: [
        {
          key: 'description',
          title: 'Description',
          fields: [
            { key: 'description', storeIn: 'root', type: 'textarea', label: 'Description', placeholder: 'Describe your unique equestrian stay...' },
          ],
        },
        // ── Entire house amenities ──
        {
          key: 'amenities_entire_house',
          title: 'Amenities (Entire House or lodge)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'entire_house' },
          fields: [
            { key: 'hotWater', storeIn: 'amenities', type: 'toggle', label: 'Hot Water', defaultValue: true },
            { key: 'centralHeating', storeIn: 'amenities', type: 'toggle', label: 'Central heating' },
            { key: 'centralAC', storeIn: 'amenities', type: 'toggle', label: 'Central AC', defaultValue: true },
            { key: 'wifi', storeIn: 'amenities', type: 'toggle', label: 'Wifi', defaultValue: true },
            { key: 'washer', storeIn: 'amenities', type: 'toggle', label: 'Washer' },
            { key: 'bedLinensProvided', storeIn: 'amenities', type: 'toggle', label: 'Bed Linens Provided', defaultValue: true },
            { key: 'kitchenEnabled', storeIn: 'amenities', type: 'toggle', label: 'Kitchen/kitchenette', defaultValue: true },
            { key: 'mealsIncluded', storeIn: 'amenities', type: 'toggle', label: 'Meals provided/included', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'fridge', storeIn: 'amenities', type: 'toggle', label: 'Fridge', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'freezer', storeIn: 'amenities', type: 'toggle', label: 'Freezer', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'microwave', storeIn: 'amenities', type: 'toggle', label: 'Microwave', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'coffeeMachine', storeIn: 'amenities', type: 'toggle', label: 'Coffee Machine', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'utensils', storeIn: 'amenities', type: 'toggle', label: 'Utensils', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'dishes', storeIn: 'amenities', type: 'toggle', label: 'Dishes', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
            { key: 'basicSpices', storeIn: 'amenities', type: 'toggle', label: 'Basic Spices', description: 'like salt, pepper, ketchup, cooking oil', visibleIf: { field: 'kitchenEnabled', op: 'eq', value: 'true' } },
          ],
        },
        {
          key: 'safety_entire_house',
          title: 'Safety',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'entire_house' },
          fields: SAFETY_SECTION.fields,
        },
        {
          key: 'unique_features_entire_house',
          title: 'Unique Property Features',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'entire_house' },
          fields: UNIQUE_FEATURES_SECTION.fields,
        },
        // ── Cabin amenities ──
        {
          key: 'amenities_cabin',
          title: 'Amenities (Cabin / Bunkhouse)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'private_cabin' },
          fields: [
            { key: 'privateBathroom', storeIn: 'amenities', type: 'toggle', label: 'Private bathroom' },
            { key: 'sharedBathroom', storeIn: 'amenities', type: 'toggle', label: 'Shared bathroom' },
            { key: 'hotShower', storeIn: 'amenities', type: 'toggle', label: 'Hot Shower' },
            { key: 'towelsProvided', storeIn: 'amenities', type: 'toggle', label: 'Towels Provided' },
            { key: 'linensProvided', storeIn: 'amenities', type: 'toggle', label: 'Linens provided' },
            { key: 'climateControl', storeIn: 'amenities', type: 'toggle', label: 'Climate control' },
            { key: 'heating', storeIn: 'amenities', type: 'toggle', label: 'Heating' },
            { key: 'ac', storeIn: 'amenities', type: 'toggle', label: 'AC' },
            { key: 'fullKitchen', storeIn: 'amenities', type: 'toggle', label: 'Full kitchen' },
            { key: 'kitchenette', storeIn: 'amenities', type: 'toggle', label: 'Kitchenette' },
            { key: 'fridge', storeIn: 'amenities', type: 'toggle', label: 'Fridge' },
            { key: 'coffeeMaker', storeIn: 'amenities', type: 'toggle', label: 'Coffee Maker' },
            { key: 'microwave', storeIn: 'amenities', type: 'toggle', label: 'Microwave' },
            { key: 'wifi', storeIn: 'amenities', type: 'toggle', label: 'Wifi' },
            { key: 'tv', storeIn: 'amenities', type: 'toggle', label: 'TV' },
            { key: 'washer', storeIn: 'amenities', type: 'toggle', label: 'Washer' },
            { key: 'dryer', storeIn: 'amenities', type: 'toggle', label: 'Dryer' },
          ],
        },
        // ── RV amenities ──
        {
          key: 'amenities_rv',
          title: 'Amenities (RV Hookup)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'rv_trailer' },
          fields: [
            { key: 'electric30Amp', storeIn: 'amenities', type: 'toggle', label: '30 amp electric' },
            { key: 'electric50Amp', storeIn: 'amenities', type: 'toggle', label: '50 amp electric' },
            { key: 'waterHookup', storeIn: 'amenities', type: 'toggle', label: 'Water' },
            { key: 'sewerHookup', storeIn: 'amenities', type: 'toggle', label: 'Sewer' },
            { key: 'wifi', storeIn: 'amenities', type: 'toggle', label: 'Wifi' },
            { key: 'dumpStation', storeIn: 'amenities', type: 'toggle', label: 'Dump Station' },
            { key: 'bigRigFriendly', storeIn: 'amenities', type: 'toggle', label: 'Big rig friendly' },
            { key: 'picnicTable', storeIn: 'amenities', type: 'toggle', label: 'Picnic table' },
            { key: 'firepit', storeIn: 'amenities', type: 'toggle', label: 'Firepit' },
            { key: 'shade', storeIn: 'amenities', type: 'toggle', label: 'Shade' },
          ],
        },
        // ── Dry camping amenities ──
        {
          key: 'amenities_dry_camping',
          title: 'Amenities (Dry Camping/Boondocking)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'dry_camping' },
          fields: [
            { key: 'potableWater', storeIn: 'amenities', type: 'toggle', label: 'Potable Water Access' },
            { key: 'nonPotableWater', storeIn: 'amenities', type: 'toggle', label: 'Non-Potable Water Access' },
            { key: 'restroomAccess', storeIn: 'amenities', type: 'toggle', label: 'Restroom Access' },
            { key: 'showerAccess', storeIn: 'amenities', type: 'toggle', label: 'Shower Access' },
            { key: 'trashDisposal', storeIn: 'amenities', type: 'toggle', label: 'Trash Disposal' },
            { key: 'bigRigFriendly', storeIn: 'amenities', type: 'toggle', label: 'Big Rig Friendly?' },
            { key: 'firepit', storeIn: 'amenities', type: 'toggle', label: 'Firepit' },
            { key: 'picnicTable', storeIn: 'amenities', type: 'toggle', label: 'Picnic table' },
            { key: 'shade', storeIn: 'amenities', type: 'toggle', label: 'Shade' },
            { key: 'coveredShelter', storeIn: 'amenities', type: 'toggle', label: 'Covered shelter' },
            { key: 'levelParking', storeIn: 'amenities', type: 'toggle', label: 'Level parking' },
            { key: 'petFriendly', storeIn: 'amenities', type: 'toggle', label: 'Pet friendly' },
            { key: 'firewoodForSale', storeIn: 'amenities', type: 'toggle', label: 'Firewood for sale' },
            { key: 'firewoodCost', storeIn: 'amenities', type: 'number', label: 'Firewood cost', unit: '$', visibleIf: { field: 'firewoodForSale', op: 'eq', value: 'true' } },
          ],
        },
        // ── Single day experience amenities ──
        {
          key: 'amenities_single_day',
          title: 'Amenities (Single day Experience, No overnights)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'single_day_experience' },
          fields: [
            { key: 'guidedTrails', storeIn: 'amenities', type: 'toggle', label: 'Guided trails', defaultValue: true },
            { key: 'independentTrails', storeIn: 'amenities', type: 'toggle', label: 'Independent trails' },
            { key: 'horseProvided', storeIn: 'amenities', type: 'toggle', label: 'Horse provided', defaultValue: true },
            { key: 'bringYourOwnHorse', storeIn: 'amenities', type: 'toggle', label: 'Bring your own horse', defaultValue: true },
          ],
        },
        {
          key: 'experience_guests_single',
          title: 'Guests',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'single_day_experience' },
          fields: EXPERIENCE_GUEST_SECTION.fields,
        },
        // ── Multi-day experience amenities ──
        {
          key: 'amenities_multi_day',
          title: 'Amenities (Multi-day Experience)',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' },
          fields: [
            { key: 'guidedTrails', storeIn: 'amenities', type: 'toggle', label: 'Guided trails', defaultValue: true },
            { key: 'independentTrails', storeIn: 'amenities', type: 'toggle', label: 'Independent trails' },
            { key: 'horseProvided', storeIn: 'amenities', type: 'toggle', label: 'Horse provided', defaultValue: true },
            { key: 'bringYourOwnHorse', storeIn: 'amenities', type: 'toggle', label: 'Bring your own horse', defaultValue: true },
            { key: 'requiredEquipmentIncluded', storeIn: 'amenities', type: 'toggle', label: 'Required equipment Included', defaultValue: true },
          ],
        },
        {
          key: 'experience_guests_multi',
          title: 'Guests',
          visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' },
          fields: EXPERIENCE_GUEST_SECTION.fields,
        },
        { ...HORSE_AMENITIES_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...HORSE_CARE_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...LODGING_AMENITIES_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...KITCHEN_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...BATHROOM_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...ENTERTAINMENT_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...SAFETY_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
        { ...UNIQUE_FEATURES_SECTION, visibleIf: { field: 'listingSubType', op: 'eq', value: 'multi_day_experience' } },
      ],
    },
    ACCESSIBILITY_STEP,
    PRICING_AVAILABILITY_STEP('guests'),
    {
      key: 'pricing_details',
      title: 'Listing Details',
      description: 'How do you charge for this listing?',
      sections: [
        {
          key: 'pricing_model',
          title: 'Pricing',
          fields: [
            { key: 'perNightEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per night', defaultValue: true },
            { key: 'perNight', storeIn: 'pricing', type: 'number', label: 'Per night price', unit: '$', visibleIf: { field: 'perNightEnabled', op: 'eq', value: 'true' } },
            { key: 'perDayEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per day' },
            { key: 'perDay', storeIn: 'pricing', type: 'number', label: 'Per day price', unit: '$', visibleIf: { field: 'perDayEnabled', op: 'eq', value: 'true' } },
            { key: 'perPersonEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per person' },
            { key: 'perPerson', storeIn: 'pricing', type: 'number', label: 'Per person price', unit: '$', visibleIf: { field: 'perPersonEnabled', op: 'eq', value: 'true' } },
            { key: 'packagePriceEnabled', storeIn: 'pricing', type: 'toggle', label: 'Package price' },
            { key: 'packagePrice', storeIn: 'pricing', type: 'number', label: 'Package price', unit: '$', visibleIf: { field: 'packagePriceEnabled', op: 'eq', value: 'true' } },
            { key: 'perRigEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per rig/trailer', visibleIf: { field: 'listingSubType', op: 'in', values: ['rv_trailer', 'dry_camping'] } },
            { key: 'perRig', storeIn: 'pricing', type: 'number', label: 'Per rig/trailer price', unit: '$', visibleIf: { field: 'perRigEnabled', op: 'eq', value: 'true' } },
          ],
        },
        {
          key: 'minimum_stay',
          title: 'Minimum Stay',
          fields: [
            {
              key: 'minimumStay',
              storeIn: 'pricing',
              type: 'radio',
              label: 'Minimum stay',
              defaultValue: 'no_minimum',
              options: [
                { value: 'no_minimum', label: 'No minimum' },
                { value: '1_night', label: '1 night' },
                { value: '2_nights', label: '2 nights' },
                { value: 'custom', label: 'Custom' },
              ],
            },
            { key: 'minimumStayCustom', storeIn: 'pricing', type: 'number', label: 'Custom minimum nights', min: 1, visibleIf: { field: 'minimumStay', op: 'eq', value: 'custom' } },
          ],
        },
        {
          key: 'add_ons',
          title: 'Add-On Services',
          fields: [
            { key: 'cleaningFeeEnabled', storeIn: 'pricing', type: 'toggle', label: 'Cleaning Fee (One-time)', defaultValue: true },
            { key: 'cleaningFee', storeIn: 'pricing', type: 'number', label: 'Cleaning fee amount', unit: '$', defaultValue: 50, visibleIf: { field: 'cleaningFeeEnabled', op: 'eq', value: 'true' } },
            { key: 'customServiceName', storeIn: 'pricing', type: 'text', label: 'Custom service name', placeholder: 'Service Name (e.g. Grooming)' },
            { key: 'customServiceFee', storeIn: 'pricing', type: 'number', label: 'Custom service fee', unit: '$' },
          ],
        },
      ],
    },
    {
      key: 'rules',
      title: 'Listing Safety & Guidelines',
      sections: [
        {
          key: 'quick_rules',
          title: 'Quick Rules',
          fields: [
            ...RULES_QUICK_RULES_FIELDS,
            { key: 'removeShoes', storeIn: 'rules', type: 'toggle', label: 'Remove shoes before entering house', visibleIf: { field: 'listingSubType', op: 'in', values: ['entire_house', 'private_cabin', 'multi_day_experience'] } },
            { key: 'noAdditionalGuestsWithoutApproval', storeIn: 'rules', type: 'toggle', label: 'No additional guests without approval' },
          ],
        },
        {
          key: 'additional_notes',
          title: 'Additional Property Notes',
          fields: [
            { key: 'additionalNotes', storeIn: 'rules', type: 'textarea', label: 'Additional notes', placeholder: 'Ex: The main gate is manual, please ensure it is closed at all times to keep horses from wandering onto the road.' },
          ],
        },
        {
          key: 'cancellation',
          title: 'Cancellation Policy',
          fields: CANCELLATION_POLICY_FIELDS,
        },
      ],
    },
    {
      key: 'media',
      title: 'Upload Photos and Videos',
      sections: [
        {
          key: 'photo_categories',
          title: 'Photos',
          fields: [
            { key: 'guestPhotos', storeIn: 'root', type: 'media_upload', label: 'Where Guests will Stay', description: 'Show sleeping areas, bathrooms, and interiors.' },
            { key: 'arrivalPhotos', storeIn: 'root', type: 'media_upload', label: 'Parking and Arrival', description: 'Show guests parking specific to this listing.' },
            { key: 'vibePhotos', storeIn: 'root', type: 'media_upload', label: 'The Experience', description: 'Show guests what makes this listing truly special.' },
          ],
        },
        {
          key: 'video',
          title: 'Video',
          fields: [
            { key: 'videoReel', storeIn: 'root', type: 'media_upload', label: 'Upload a video', description: 'MP4 or MOV, up to 60 seconds.' },
          ],
        },
      ],
    },
    CHECKIN_STEP,
  ],
};

// ─── HORSE ACCOMMODATION config ───────────────────────────────────────────────

export const HORSE_ACCOMMODATION_CONFIG: ListingCategoryConfig = {
  category: 'horse_accommodation',
  label: 'Horse accommodations only',
  description: 'Stalls, pasture, or layover space for horses. Travelers book horse care without adding guest lodging.',
  steps: [
    {
      key: 'basic_info',
      title: 'Add Listing',
      sections: [
        {
          key: 'listing_name',
          title: 'Name of the Listing',
          description: 'What travelers see when booking your horse accommodations',
          fields: [
            { key: 'title', storeIn: 'root', type: 'text', label: 'Name of the Listing', placeholder: 'Enter', required: true },
          ],
        },
        {
          key: 'listing_sub_type',
          title: 'What best describes the listing?',
          fields: [
            {
              key: 'listingSubType',
              storeIn: 'root',
              type: 'radio',
              label: 'Listing type',
              required: true,
              options: [
                { value: 'horse_layover', label: 'Horse layover only', description: 'Stalls/pasture, single-night stay' },
              ],
            },
          ],
        },
        {
          key: 'capacity',
          title: 'Who can this listing accommodate?',
          fields: [
            { key: 'numberOfRigs', storeIn: 'root', type: 'counter', label: 'Number of rigs', min: 0, defaultValue: 1 },
            { key: 'maxTrailerLength', storeIn: 'root', type: 'select', label: 'Maximum trailer length', unit: 'ft', defaultValue: '35', options: TRAILER_LENGTH_OPTIONS },
            { key: 'parkingType', storeIn: 'root', type: 'radio', label: 'Parking Type', options: PARKING_TYPE_OPTIONS },
            { key: 'numberOfHorses', storeIn: 'root', type: 'counter', label: 'Number of horses', min: 0, defaultValue: 2 },
            { key: 'numberOfStalls', storeIn: 'root', type: 'counter', label: 'Number of stalls', min: 0, defaultValue: 2 },
            { key: 'numberOfPaddocks', storeIn: 'root', type: 'counter', label: 'Number of paddocks', min: 0, defaultValue: 0 },
            // `numberOfStalls` above is descriptive only — it tells guests how big the
            // barn is. `unitsTotal` is the one that actually gates availability, which
            // is why both exist and why the label spells out the difference.
            { key: 'unitsTotal', storeIn: 'root', type: 'counter', label: 'How many stalls can be booked separately?', description: 'Set this to the number of stalls different guests can book at the same time. Leave at 1 to rent the whole barn to one guest — above 1, your nightly price is charged per stall.', min: 1, defaultValue: 1 },
          ],
        },
        {
          key: 'privacy',
          title: 'Is this a private or shared space?',
          fields: [
            {
              key: 'privacyMode',
              storeIn: 'root',
              type: 'radio',
              label: 'Privacy type',
              required: true,
              options: [
                { value: 'private_horse_spaces', label: 'Private horse spaces', description: 'Travelers get exclusive use of the stalls, turnout, and trailer spots described for their booking.' },
                { value: 'shared_with_host_on_site', label: 'Shared with host on-site', description: 'You live or work on-site; travelers may share barn aisles or commons with your routine.' },
                { value: 'shared_with_other_travelers', label: 'Shared with other travelers', description: 'Turnout, wash racks, or barn commons may overlap with other bookings.' },
              ],
            },
          ],
        },
      ],
    },
    {
      key: 'horse_amenities',
      title: 'Tell guests about the place',
      description: 'Describe the stalls, turnout, facilities, and the atmosphere.',
      sections: [
        {
          key: 'description',
          title: 'Description',
          fields: [
            { key: 'description', storeIn: 'root', type: 'textarea', label: 'Description', placeholder: 'Describe your unique equestrian stay...' },
          ],
        },
        HORSE_AMENITIES_SECTION,
        HORSE_CARE_LAYOVER_SECTION,
        SAFETY_SECTION,
      ],
    },
    ACCESSIBILITY_STEP,
    PRICING_AVAILABILITY_STEP('travelers'),
    {
      key: 'pricing_details',
      title: 'Listing Details',
      description: 'How do you charge for horse accommodations?',
      sections: [
        {
          key: 'pricing_model',
          title: 'Pricing',
          fields: [
            { key: 'perDayEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per day' },
            { key: 'perDay', storeIn: 'pricing', type: 'number', label: 'Per day price', unit: '$', visibleIf: { field: 'perDayEnabled', op: 'eq', value: 'true' } },
            { key: 'perNightEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per night', defaultValue: true },
            { key: 'perNight', storeIn: 'pricing', type: 'number', label: 'Per night price', unit: '$', visibleIf: { field: 'perNightEnabled', op: 'eq', value: 'true' } },
            { key: 'perHorseEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per horse' },
            { key: 'perHorse', storeIn: 'pricing', type: 'number', label: 'Per horse price', unit: '$', visibleIf: { field: 'perHorseEnabled', op: 'eq', value: 'true' } },
            { key: 'perStallEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per stall' },
            { key: 'perStall', storeIn: 'pricing', type: 'number', label: 'Per stall price', unit: '$', visibleIf: { field: 'perStallEnabled', op: 'eq', value: 'true' } },
            { key: 'perTieStallEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per tie stall' },
            { key: 'perTieStall', storeIn: 'pricing', type: 'number', label: 'Per tie stall price', unit: '$', visibleIf: { field: 'perTieStallEnabled', op: 'eq', value: 'true' } },
            { key: 'perPaddockEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per paddock' },
            { key: 'perPaddock', storeIn: 'pricing', type: 'number', label: 'Per paddock price', unit: '$', visibleIf: { field: 'perPaddockEnabled', op: 'eq', value: 'true' } },
            { key: 'perPastureEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per pasture' },
            { key: 'perPasture', storeIn: 'pricing', type: 'number', label: 'Per pasture price', unit: '$', visibleIf: { field: 'perPastureEnabled', op: 'eq', value: 'true' } },
            { key: 'perStallWithRunEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per Stall with run' },
            { key: 'perStallWithRun', storeIn: 'pricing', type: 'number', label: 'Per stall with run price', unit: '$', visibleIf: { field: 'perStallWithRunEnabled', op: 'eq', value: 'true' } },
            { key: 'perRigEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per rig/trailer' },
            { key: 'perRig', storeIn: 'pricing', type: 'number', label: 'Per rig/trailer price', unit: '$', visibleIf: { field: 'perRigEnabled', op: 'eq', value: 'true' } },
            { key: 'perPersonEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per person' },
            { key: 'perPerson', storeIn: 'pricing', type: 'number', label: 'Per person price', unit: '$', visibleIf: { field: 'perPersonEnabled', op: 'eq', value: 'true' } },
            { key: 'packagePriceEnabled', storeIn: 'pricing', type: 'toggle', label: 'Package price' },
            { key: 'packagePrice', storeIn: 'pricing', type: 'number', label: 'Package price', unit: '$', visibleIf: { field: 'packagePriceEnabled', op: 'eq', value: 'true' } },
          ],
        },
        {
          key: 'minimum_stay',
          title: 'Minimum Stay',
          fields: [
            {
              key: 'minimumStay',
              storeIn: 'pricing',
              type: 'radio',
              label: 'Minimum stay',
              defaultValue: 'no_minimum',
              options: [
                { value: 'no_minimum', label: 'No minimum' },
                { value: '1_night', label: '1 night' },
                { value: '2_nights', label: '2 nights' },
                { value: 'custom', label: 'Custom' },
              ],
            },
            { key: 'minimumStayCustom', storeIn: 'pricing', type: 'number', label: 'Custom minimum nights', min: 1, visibleIf: { field: 'minimumStay', op: 'eq', value: 'custom' } },
          ],
        },
        {
          key: 'add_ons',
          title: 'Add-On Services',
          fields: [
            { key: 'shavingsEnabled', storeIn: 'pricing', type: 'toggle', label: 'Shavings' },
            { key: 'shavingsFee', storeIn: 'pricing', type: 'number', label: 'Shavings fee', unit: '$', visibleIf: { field: 'shavingsEnabled', op: 'eq', value: 'true' } },
            { key: 'feedEnabled', storeIn: 'pricing', type: 'toggle', label: 'Feed' },
            { key: 'feedFee', storeIn: 'pricing', type: 'number', label: 'Feed fee', unit: '$', visibleIf: { field: 'feedEnabled', op: 'eq', value: 'true' } },
            { key: 'blanketServiceEnabled', storeIn: 'pricing', type: 'toggle', label: 'Blanket service', defaultValue: true },
            { key: 'blanketServiceFee', storeIn: 'pricing', type: 'number', label: 'Blanket service fee', unit: '$', visibleIf: { field: 'blanketServiceEnabled', op: 'eq', value: 'true' } },
            { key: 'muckingEnabled', storeIn: 'pricing', type: 'toggle', label: 'Mucking service' },
            { key: 'muckingFee', storeIn: 'pricing', type: 'number', label: 'Mucking fee', unit: '$', visibleIf: { field: 'muckingEnabled', op: 'eq', value: 'true' } },
            { key: 'trailGuideEnabled', storeIn: 'pricing', type: 'toggle', label: 'Trail Guide' },
            { key: 'trailGuideFee', storeIn: 'pricing', type: 'number', label: 'Trail guide fee', unit: '$', visibleIf: { field: 'trailGuideEnabled', op: 'eq', value: 'true' } },
            { key: 'cleaningFeeEnabled', storeIn: 'pricing', type: 'toggle', label: 'Cleaning Fee (One-time)', defaultValue: true },
            { key: 'cleaningFee', storeIn: 'pricing', type: 'number', label: 'Cleaning fee amount', unit: '$', defaultValue: 50, visibleIf: { field: 'cleaningFeeEnabled', op: 'eq', value: 'true' } },
            { key: 'customServiceName', storeIn: 'pricing', type: 'text', label: 'Custom service name', placeholder: 'Service Name (e.g. Grooming)' },
            { key: 'customServiceFee', storeIn: 'pricing', type: 'number', label: 'Custom service fee', unit: '$' },
          ],
        },
      ],
    },
    {
      key: 'rules',
      title: 'Listing Safety & Guidelines',
      sections: [
        {
          key: 'quick_rules',
          title: 'Quick Rules',
          fields: RULES_QUICK_RULES_FIELDS,
        },
        {
          key: 'additional_notes',
          title: 'Additional barn notes',
          fields: [
            { key: 'additionalNotes', storeIn: 'rules', type: 'textarea', label: 'Additional barn notes', placeholder: 'Ex: The main gate is manual, please ensure it is closed at all times to keep horses from wandering onto the road.' },
          ],
        },
        {
          key: 'cancellation',
          title: 'Cancellation Policy',
          fields: CANCELLATION_POLICY_FIELDS,
        },
      ],
    },
    {
      key: 'media',
      title: 'Upload Photos and Videos',
      sections: [
        {
          key: 'photo_categories',
          title: 'Photos',
          fields: [
            { key: 'horseFacilityPhotos', storeIn: 'root', type: 'media_upload', label: 'Where Horses will Stay', description: 'Show stalls, pastures, paddocks, fencing, and barn amenities.' },
            { key: 'arrivalPhotos', storeIn: 'root', type: 'media_upload', label: 'Parking and Arrival', description: 'Show trailer parking, stop turns, and where rigs stop near the barn.' },
            { key: 'ridingPhotos', storeIn: 'root', type: 'media_upload', label: 'Riding areas and facilities', description: 'Optional: arenas, round pens, or trails riders may use during their visit.' },
            { key: 'vibePhotos', storeIn: 'root', type: 'media_upload', label: 'The Experience', description: 'Show the feel of your barn and how you care for horses.' },
          ],
        },
        {
          key: 'video',
          title: 'Video',
          fields: [
            { key: 'videoReel', storeIn: 'root', type: 'media_upload', label: 'Upload a video', description: 'MP4 or MOV, up to 60 seconds.' },
          ],
        },
      ],
    },
    {
      ...CHECKIN_STEP,
      sections: CHECKIN_STEP.sections.map((s) =>
        s.key === 'arrival'
          ? { ...s, description: 'Help travelers arrive safely with trailers and horses.' }
          : s,
      ),
    },
  ],
};


// ─── DAY EXPERIENCE config (New) ──────────────────────────────────────────────────

export const DAY_EXPERIENCE_CONFIG: ListingCategoryConfig = {
  category: 'day_experience',
  label: 'Day Experience Onboarding Flow (New)',
  description: 'Trail Ride, Guided Ride, Lesson / Training, Clinic, etc.',
  steps: [
    {
      key: 'experience_type_and_overview',
      title: 'Experience Type & Overview',
      sections: [
        {
          key: 'experience_type',
          title: 'Experience Type',
          fields: [
            {
              key: 'experienceType',
              storeIn: 'amenities',
              type: 'checkbox_group',
              label: 'Select one or more categories',
              options: [
                { value: 'trail_ride', label: 'Trail Ride' },
                { value: 'guided_ride', label: 'Guided Ride' },
                { value: 'lesson_training', label: 'Lesson / Training' },
                { value: 'clinic', label: 'Clinic' },
                { value: 'competition_event', label: 'Competition / Event' },
                { value: 'workshop_non_riding', label: 'Workshop (non-riding)' },
                { value: 'facility_rental', label: 'Facility Rental' },
                { value: 'horse_leasing_access', label: 'Horse Leasing / Ride Access' },
                { value: 'other', label: 'Other' },
              ],
            },
            {
              key: 'experienceTypeOther',
              storeIn: 'amenities',
              type: 'text',
              label: 'Other Experience Type',
              visibleIf: { field: 'experienceType', op: 'in', values: ['other'] },
            }
          ]
        },
        {
          key: 'experience_overview',
          title: 'Experience Overview',
          fields: [
            { key: 'title', storeIn: 'root', type: 'text', label: 'Title', required: true },
            { key: 'tagline', storeIn: 'amenities', type: 'text', label: 'Short tagline' },
            { key: 'description', storeIn: 'root', type: 'textarea', label: 'Full description', required: true },
            { key: 'specialFeature', storeIn: 'amenities', type: 'textarea', label: 'What makes this experience special?' },
          ]
        }
      ]
    },
    {
      key: 'duration_and_scheduling',
      title: 'Duration & Scheduling',
      sections: [
        {
          key: 'duration_format',
          title: 'Duration and Format',
          fields: [
            {
              key: 'experienceDuration',
              storeIn: 'amenities',
              type: 'radio',
              label: 'Duration options',
              options: [
                { value: 'under_1_hour', label: 'Under 1 hour' },
                { value: '1_to_3_hours', label: '1–3 hours' },
                { value: 'half_day', label: 'Half day' },
                { value: 'full_day', label: 'Full day' },
                { value: 'multi_day_non_overnight', label: 'Multi-day (non-overnight)' },
              ]
            },
            {
              key: 'maxExperienceDays',
              storeIn: 'amenities',
              type: 'counter',
              label: 'Maximum number of consecutive days a guest can book',
              description: 'How many days in a row this experience can be booked for at once, e.g. a 3-day clinic.',
              min: 2,
              defaultValue: 3,
              visibleIf: { field: 'experienceDuration', op: 'eq', value: 'multi_day_non_overnight' },
            },
            {
              key: 'experienceFormat',
              storeIn: 'amenities',
              type: 'radio',
              label: 'Format options',
              options: [
                { value: 'private', label: 'Private' },
                { value: 'group', label: 'Group' },
              ]
            }
          ]
        },
        {
          key: 'scheduling_model',
          title: 'Scheduling Model',
          fields: [
            {
              key: 'schedulingModel',
              storeIn: 'amenities',
              type: 'radio',
              label: 'Scheduling type',
              options: [
                { value: 'fixed_schedule', label: 'Fixed Schedule', description: 'Host sets specific dates and times' },
                { value: 'recurring_availability', label: 'Recurring Availability', description: 'Host sets days of the week and time blocks' },
                { value: 'request_to_book', label: 'Request to Book', description: 'Guest submits request and host approves' },
              ]
            }
          ]
        }
      ]
    },
    {
      key: 'pricing_and_capacity',
      title: 'Pricing & Capacity',
      sections: [
        {
          key: 'capacity',
          title: 'Capacity',
          fields: [
            { key: 'guestCapacity', storeIn: 'root', type: 'counter', label: 'Maximum number of participants per session', min: 1, defaultValue: 1 },
            { key: 'minGuestCapacity', storeIn: 'root', type: 'counter', label: 'Minimum participants per booking', description: 'Optional — 0 means no minimum. Bookings for fewer participants than this are rejected.', min: 0, defaultValue: 0 },
            // Without this a session is all-or-nothing: the first booking of two
            // riders would close a session that still has eight places open.
            { key: 'unitsTotal', storeIn: 'root', type: 'counter', label: 'How many separate bookings can join one session?', description: 'Leave at 1 if one booking takes the whole session. Raise it to let several groups book the same session, up to your participant limit.', min: 1, defaultValue: 1 },
            { key: 'maxSpectators', storeIn: 'amenities', type: 'counter', label: 'Maximum number of spectators (optional)', min: 0, defaultValue: 0 },
          ]
        },
        {
          key: 'pricing',
          title: 'Pricing Structures',
          fields: [
            { key: 'flatRatePerPersonEnabled', storeIn: 'pricing', type: 'toggle', label: 'Flat rate per person' },
            { key: 'flatRatePerPerson', storeIn: 'pricing', type: 'number', label: 'Amount', unit: '$', visibleIf: { field: 'flatRatePerPersonEnabled', op: 'eq', value: 'true' } },
            
            { key: 'groupPricingEnabled', storeIn: 'pricing', type: 'toggle', label: 'Group pricing' },
            { key: 'groupPricing', storeIn: 'pricing', type: 'number', label: 'Amount', unit: '$', visibleIf: { field: 'groupPricingEnabled', op: 'eq', value: 'true' } },
            
            { key: 'tieredPricingEnabled', storeIn: 'pricing', type: 'toggle', label: 'Tiered pricing (e.g., adult/child)' },
            { key: 'tieredPricingAdult', storeIn: 'pricing', type: 'number', label: 'Adult Price', unit: '$', visibleIf: { field: 'tieredPricingEnabled', op: 'eq', value: 'true' } },
            { key: 'tieredPricingChild', storeIn: 'pricing', type: 'number', label: 'Child Price', unit: '$', visibleIf: { field: 'tieredPricingEnabled', op: 'eq', value: 'true' } },
            
            { key: 'perHorseFeeEnabled', storeIn: 'pricing', type: 'toggle', label: 'Per horse fee' },
            { key: 'perHorseFee', storeIn: 'pricing', type: 'number', label: 'Amount', unit: '$', visibleIf: { field: 'perHorseFeeEnabled', op: 'eq', value: 'true' } },
          ]
        },
        {
          key: 'pricing_addons',
          title: 'Optional Add-ons',
          fields: [
            { key: 'horseRentalEnabled', storeIn: 'pricing', type: 'toggle', label: 'Horse rental' },
            { key: 'horseRentalFee', storeIn: 'pricing', type: 'number', label: 'Fee', unit: '$', visibleIf: { field: 'horseRentalEnabled', op: 'eq', value: 'true' } },
            { key: 'equipmentEnabled', storeIn: 'pricing', type: 'toggle', label: 'Equipment' },
            { key: 'equipmentFee', storeIn: 'pricing', type: 'number', label: 'Fee', unit: '$', visibleIf: { field: 'equipmentEnabled', op: 'eq', value: 'true' } },
            { key: 'guideServicesEnabled', storeIn: 'pricing', type: 'toggle', label: 'Trainer or guide services' },
            { key: 'guideServicesFee', storeIn: 'pricing', type: 'number', label: 'Fee', unit: '$', visibleIf: { field: 'guideServicesEnabled', op: 'eq', value: 'true' } },
          ]
        }
      ]
    },
    {
      key: 'requirements_and_features',
      title: 'Requirements & Included Features',
      sections: [
        {
          key: 'rider_requirements',
          title: 'Rider Requirements',
          fields: [
            {
              key: 'skillLevel',
              storeIn: 'amenities',
              type: 'checkbox_group',
              label: 'Skill level',
              options: [
                { value: 'beginner', label: 'Beginner' },
                { value: 'intermediate', label: 'Intermediate' },
                { value: 'advanced', label: 'Advanced' },
              ]
            },
            { key: 'ageRestrictionsEnabled', storeIn: 'amenities', type: 'toggle', label: 'Age restrictions' },
            { key: 'minimumAge', storeIn: 'amenities', type: 'number', label: 'Minimum age', visibleIf: { field: 'ageRestrictionsEnabled', op: 'eq', value: 'true' } },
            { key: 'weightLimitEnabled', storeIn: 'amenities', type: 'toggle', label: 'Weight limits (optional)' },
            { key: 'maxWeight', storeIn: 'amenities', type: 'number', label: 'Maximum weight', unit: 'lbs', visibleIf: { field: 'weightLimitEnabled', op: 'eq', value: 'true' } },
          ]
        },
        {
          key: 'horse_requirements',
          title: 'Horse Requirements (if applicable)',
          fields: [
            { key: 'cogginsRequired', storeIn: 'rules', type: 'radio', label: 'Coggins required', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
            { key: 'vaccinationRequirements', storeIn: 'rules', type: 'textarea', label: 'Vaccination requirements' },
            { key: 'stallionPolicy', storeIn: 'rules', type: 'textarea', label: 'Stallion policy' },
            { key: 'maxHorsesAllowed', storeIn: 'rules', type: 'number', label: 'Maximum number of horses allowed' },
          ]
        },
        {
          key: 'included_features',
          title: 'Included Features',
          fields: [
            { key: 'horseProvided', storeIn: 'amenities', type: 'toggle', label: 'Horse provided' },
            { key: 'tackIncluded', storeIn: 'amenities', type: 'toggle', label: 'Tack included' },
            { key: 'guideIncluded', storeIn: 'amenities', type: 'toggle', label: 'Guide or trainer included' },
            { key: 'foodIncluded', storeIn: 'amenities', type: 'toggle', label: 'Food or snacks included' },
            { key: 'photographyIncluded', storeIn: 'amenities', type: 'toggle', label: 'Photography included' },
            { key: 'facilityAccess', storeIn: 'amenities', type: 'toggle', label: 'Facility access' },
          ]
        }
      ]
    },
    {
      key: 'logistics_safety',
      title: 'Logistics, Safety & Policies',
      sections: [
        {
          key: 'location_logistics',
          title: 'Location and Logistics',
          fields: [
            { key: 'trailerFriendlyParking', storeIn: 'amenities', type: 'radio', label: 'Trailer-friendly parking', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
            { key: 'checkinInstructionsExt', storeIn: 'checkinInstructions', type: 'textarea', label: 'Check-in instructions' },
            { key: 'arrivalBufferTime', storeIn: 'checkinInstructions', type: 'text', label: 'Required arrival buffer time', placeholder: 'e.g. 15 minutes prior' },
          ]
        },
        {
          key: 'safety_liability',
          title: 'Safety and Liability',
          fields: [
            { key: 'helmetRequirement', storeIn: 'rules', type: 'radio', label: 'Helmet requirement', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
            { key: 'waiverRequirement', storeIn: 'rules', type: 'radio', label: 'Waiver requirement', options: [{ value: 'upload', label: 'Upload' }, { value: 'platform_provided', label: 'Platform-provided' }, { value: 'none', label: 'None' }] },
            { key: 'emergencyContactInfo', storeIn: 'rules', type: 'textarea', label: 'Emergency contact information' },
            { key: 'onSiteStaffAvailability', storeIn: 'rules', type: 'textarea', label: 'On-site staff availability' },
          ]
        },
        {
          key: 'cancellation',
          title: 'Cancellation Policy',
          fields: CANCELLATION_POLICY_FIELDS,
        }
      ]
    },
    {
      key: 'media',
      title: 'Media Upload',
      sections: [
        {
          key: 'photo_categories',
          title: 'Photos',
          fields: [
            { key: 'experiencePhotos', storeIn: 'root', type: 'media_upload', label: 'Photos and/or videos representing the experience' },
            { key: 'actionPhotos', storeIn: 'root', type: 'media_upload', label: 'Action-based and environment-focused content' },
          ],
        },
      ],
    },
  ],
};

// ─── ALL-INCLUSIVE OVERNIGHT EXPERIENCE config (New) ──────────────────────────
// Multi-day stays with lodging, meals, riding, and activities bundled into one
// flat rate per person. Custom fields live in JSON buckets (amenities/rules/
// checkinInstructions); only title/description/guestCapacity map to root columns
// and pricing.flatRatePerPerson auto-syncs into basePrice.

export const ALL_INCLUSIVE_CONFIG: ListingCategoryConfig = {
  category: 'all_inclusive',
  label: 'All-inclusive overnight experience',
  description:
    'Multi-day stays with lodging, meals, riding, and activities bundled in one flat rate per person.',
  steps: [
    {
      key: 'experience_overview',
      title: 'Experience overview',
      sections: [
        {
          key: 'experience_overview',
          title: 'Tell guests about this experience',
          description:
            'All-inclusive overnight experiences include lodging, meals, and activities in one flat rate.',
          fields: [
            { key: 'title', storeIn: 'root', type: 'text', label: 'Experience title', placeholder: 'e.g. Ranch & Ride Weekend Retreat', required: false },
            { key: 'summary', storeIn: 'amenities', type: 'text', label: 'One-line summary', placeholder: 'A short hook that appears in search' },
            { key: 'description', storeIn: 'root', type: 'textarea', label: 'Detailed description', placeholder: 'Describe the full experience — lodging, meals, riding, and atmosphere.' },
            { key: 'specialFeature', storeIn: 'amenities', type: 'textarea', label: 'What makes it special', description: 'Highlight what sets your experience apart from a typical stay.', placeholder: 'Private trails, chef-prepared meals, sunset rides...' },
            { key: 'itinerary', storeIn: 'amenities', type: 'textarea', label: 'Experience itinerary', description: 'What guests should expect each day — arrival through departure.', placeholder: 'Day 1: Arrive and settle in... Day 2: Morning trail ride...' },
          ],
        },
      ],
    },
    {
      key: 'duration',
      title: 'Duration',
      sections: [
        {
          key: 'duration',
          title: 'How long is this experience?',
          description: 'Set the number of overnight nights and total calendar days.',
          fields: [
            { key: 'overnightNights', storeIn: 'amenities', type: 'counter', label: 'Overnight nights', min: 1, defaultValue: 4 },
            { key: 'totalDays', storeIn: 'amenities', type: 'counter', label: 'Total days', min: 1, defaultValue: 8 },
          ],
        },
      ],
    },
    {
      key: 'inclusions',
      title: 'Activities and requirements',
      sections: [
        {
          key: 'included_activities',
          title: 'What activities are included?',
          description: 'Select all activities guests can enjoy during the experience.',
          fields: [
            {
              key: 'includedActivities',
              storeIn: 'amenities',
              type: 'checkbox_group',
              label: 'Included activities',
              required: false,
              options: [
                { value: 'trail_riding', label: 'Trail riding' },
                { value: 'hiking', label: 'Hiking' },
                { value: 'hunting', label: 'Hunting' },
                { value: 'other', label: 'Other' },
              ],
            },
            { key: 'includedActivitiesOther', storeIn: 'amenities', type: 'text', label: 'Other activity', visibleIf: { field: 'includedActivities', op: 'in', values: ['other'] } },
          ],
        },
        {
          key: 'rider_requirements',
          title: 'Rider skill level',
          description: 'Select the riding skill levels this experience is suitable for.',
          fields: [
            {
              key: 'riderSkillLevel',
              storeIn: 'amenities',
              type: 'checkbox_group',
              label: 'Rider skill level',
              required: false,
              options: [
                { value: 'beginner', label: 'Beginner' },
                { value: 'intermediate', label: 'Intermediate' },
                { value: 'advanced', label: 'Advanced' },
              ],
            },
          ],
        },
        {
          key: 'horse_availability',
          title: 'Horse availability',
          description: 'Let guests know whether you provide horses or they may bring their own.',
          fields: [
            {
              key: 'horseAvailability',
              storeIn: 'amenities',
              type: 'radio',
              label: 'Horse availability',
              required: false,
              options: [
                { value: 'host_provided', label: 'Horses provided by host', description: 'Guests ride your horses — most common for this listing type.' },
                { value: 'bring_your_own', label: 'Guests may bring their own horses', description: 'BYOH only — you provide lodging and activities.' },
                { value: 'both', label: 'Both options available', description: 'Host horses and guest-owned horses are welcome.' },
              ],
            },
          ],
        },
      ],
    },
    {
      key: 'capacity_pricing',
      title: 'Capacity and pricing',
      sections: [
        {
          key: 'guest_capacity',
          title: 'Guest capacity',
          description: 'Maximum number of guests per booking for this experience.',
          fields: [
            { key: 'guestCapacity', storeIn: 'root', type: 'counter', label: 'Maximum guests', min: 1, defaultValue: 1 },
            { key: 'minGuestCapacity', storeIn: 'root', type: 'counter', label: 'Minimum guests per booking', description: 'Optional — 0 means no minimum. Bookings for fewer guests than this are rejected.', min: 0, defaultValue: 0 },
            { key: 'unitsTotal', storeIn: 'root', type: 'counter', label: 'How many bookings can run at the same time?', description: 'Leave at 1 if one booking takes over the whole experience for those dates. Raise it to host several parties at once — the per-person rate is then charged per booking.', min: 1, defaultValue: 1 },
          ],
        },
        {
          key: 'pricing',
          title: 'Flat-rate pricing',
          description: 'One price per person covers the full all-inclusive experience.',
          fields: [
            { key: 'flatRatePerPerson', storeIn: 'pricing', type: 'number', label: 'Rate per person', unit: '$', required: false, description: 'This flat rate should include lodging, meals, and included activities for the full experience duration.' },
          ],
        },
      ],
    },
    {
      key: 'location',
      title: 'Location',
      sections: [
        {
          key: 'location',
          title: 'Location',
          fields: [
            { key: 'locationNotes', storeIn: 'checkinInstructions', type: 'textarea', label: 'Location notes', placeholder: 'Property entrance, gate code, landmarks' },
            { key: 'meetingPointInstructions', storeIn: 'checkinInstructions', type: 'textarea', label: 'Meeting point instructions', placeholder: 'Where to park, who to ask for, check-in time' },
          ],
        },
      ],
    },
    {
      key: 'safety_liability',
      title: 'Safety and liability',
      sections: [
        {
          key: 'safety_liability',
          title: 'Safety and liability',
          description: 'Set waiver and emergency contact expectations before guests book.',
          fields: [
            {
              key: 'waiverRequirement',
              storeIn: 'rules',
              type: 'radio',
              label: 'Waiver requirement',
              description: 'How guests acknowledge risk before participating.',
              required: false,
              defaultValue: 'upload',
              options: [
                { value: 'upload', label: 'Upload your own waiver', description: 'Guests sign your waiver before arrival.' },
                { value: 'platform_provided', label: 'Use platform waiver', description: 'RideJoy provides a standard waiver for guests.' },
                { value: 'none', label: 'No waiver required', description: 'You handle liability another way.' },
              ],
            },
            { key: 'emergencyContactInfo', storeIn: 'rules', type: 'textarea', label: 'Emergency contact information', placeholder: 'Who guests should contact in an emergency and how to reach them', required: true },
          ],
        },
      ],
    },
    {
      key: 'media',
      title: 'Photos and video',
      sections: [
        {
          key: 'photo_categories',
          title: 'Experience photos',
          description: 'Add photos of lodging, trails, meals, and activities.',
          fields: [
            { key: 'vibePhotos', storeIn: 'root', type: 'media_upload', label: 'Experience photos', description: 'Add photos of lodging, trails, meals, and activities.' },
          ],
        },
        {
          key: 'video',
          title: 'Video',
          fields: [
            { key: 'videoReel', storeIn: 'root', type: 'media_upload', label: 'Upload a video', description: 'MP4 or MOV, up to 60 seconds.' },
          ],
        },
      ],
    },
    {
      key: 'cancellation',
      title: 'Cancellation policy',
      sections: [
        {
          key: 'cancellation',
          title: 'Cancellation Policy',
          description: 'Choose how cancellations and refunds work for this listing.',
          fields: CANCELLATION_POLICY_FIELDS,
        },
      ],
    },
  ],
};

// ─── COMBINED config ─────────────────────────────────────────────────

export const COMBINED_CONFIG: ListingCategoryConfig = {
  category: 'combined',
  label: 'Guest lodging + Horse accommodations + Day Experience',
  description: 'Multi-day stays that include lodging, barn space, and daytime experiences.',
  steps: [
    ...GUEST_LISTING_CONFIG.steps.slice(0, 2),
    ...HORSE_ACCOMMODATION_CONFIG.steps.slice(1, 2),
    ...DAY_EXPERIENCE_CONFIG.steps.slice(0, 2),
    DAY_EXPERIENCE_CONFIG.steps[3],
    ACCESSIBILITY_STEP,
    PRICING_AVAILABILITY_STEP('guests'),
    ...GUEST_LISTING_CONFIG.steps.slice(4),
  ],
};

export const LISTING_CONFIGS: Record<string, ListingCategoryConfig> = {
  guest_listing: GUEST_LISTING_CONFIG,
  horse_accommodation: HORSE_ACCOMMODATION_CONFIG,
  combined: COMBINED_CONFIG,
  day_experience: DAY_EXPERIENCE_CONFIG,
  all_inclusive: ALL_INCLUSIVE_CONFIG,
};

export interface AmenityCatalogEntry {
  /** Machine key — exactly what the search filter accepts (?amenities=key). */
  key: string;
  label: string;
  description?: string;
}

export interface AmenityCatalogGroup {
  key: string;
  title: string;
  amenities: AmenityCatalogEntry[];
}

let amenityCatalogCache: AmenityCatalogGroup[] | null = null;

/**
 * Grouped catalog of every filterable amenity toggle across all listing
 * categories, deduped by key (first occurrence wins). Powers the traveler
 * search filter UI: the frontend renders these as filter options and passes
 * the selected `key`s to `GET /traveler/listings?amenities=...` — the same
 * keys the search then records in `search_performed` analytics events, so
 * amenity demand tracking stays consistent end to end.
 *
 * Only `toggle` fields are included: those are stored as `key: true` in the
 * amenities jsonb, which is the shape the search's jsonpath filter matches.
 * Memoized — the config is static.
 */
export function getAmenityCatalog(): AmenityCatalogGroup[] {
  if (amenityCatalogCache) return amenityCatalogCache;

  const groups = new Map<string, AmenityCatalogGroup>();
  const seenKeys = new Set<string>();

  for (const config of Object.values(LISTING_CONFIGS)) {
    for (const step of config.steps) {
      for (const section of step.sections) {
        const toggles = section.fields.filter(
          (f) =>
            f.storeIn === 'amenities' &&
            f.type === 'toggle' &&
            !seenKeys.has(f.key),
        );
        if (toggles.length === 0) continue;

        let group = groups.get(section.key);
        if (!group) {
          group = {
            key: section.key,
            // "Amenities (Entire House or lodge)" → "Entire House or lodge"
            title: section.title.replace(/^Amenities \((.+)\)$/, '$1'),
            amenities: [],
          };
          groups.set(section.key, group);
        }
        for (const f of toggles) {
          seenKeys.add(f.key);
          group.amenities.push({
            key: f.key,
            label: f.label,
            ...(f.description && { description: f.description }),
          });
        }
      }
    }
  }

  amenityCatalogCache = [...groups.values()];
  return amenityCatalogCache;
}

let amenityLabelMapCache: Record<string, string> | null = null;

/**
 * Flat `amenityKey → human label` map aggregated across every listing-category
 * config (every field with `storeIn: 'amenities'`). Lets host-facing surfaces
 * such as the Opportunity Radar render friendly amenity names without each
 * caller re-walking the config tree. Memoized — the config is static.
 */
export function getAmenityLabelMap(): Record<string, string> {
  if (amenityLabelMapCache) return amenityLabelMapCache;
  const map: Record<string, string> = {};
  for (const config of Object.values(LISTING_CONFIGS)) {
    for (const step of config.steps) {
      for (const section of step.sections) {
        for (const field of section.fields) {
          if (field.storeIn === 'amenities') {
            map[field.key] = field.label;
          }
        }
      }
    }
  }
  amenityLabelMapCache = map;
  return map;
}
