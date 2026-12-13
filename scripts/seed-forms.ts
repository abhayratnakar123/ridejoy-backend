import 'dotenv/config';
import { DataSource } from 'typeorm';
import dataSource from '../ormconfig';
import { Form } from '../src/modules/forms/entities/form.entity';

async function seed(ds: DataSource) {
  const formRepo = ds.getRepository(Form);

  // Check if the business_profile form already exists
  const existing = await formRepo.findOne({
    where: { formKey: 'business_profile', version: 1 },
  });

  if (existing) {
    console.log('Form "business_profile" v1 already exists; skipping');
    return;
  }

  // Seed the business profile form with all steps and fields
  const businessProfileForm = formRepo.create({
    formKey: 'business_profile',
    profileType: 'business',
    version: 1,
    status: 'published',
    title: 'Business Profile Setup',
    description: 'Complete your business profile to start hosting',
    steps: [
      // Step 1: What can guests do?
      {
        title: 'What can guests do?',
        description: 'Select the activities guests can enjoy at your property',
        stepOrder: 1,
        progressPercent: 25,
        fields: [
          {
            fieldKey: 'offers_overnight_boarding',
            type: 'toggle',
            label: 'Overnight Boarding',
            helpText: 'Guests can leave their horses overnight',
            required: false,
            fieldOrder: 1,
          },
          {
            fieldKey: 'offers_human_lodging',
            type: 'toggle',
            label: 'Human Lodging',
            helpText: 'Guests can stay in guest rooms or cottages',
            required: false,
            fieldOrder: 2,
          },
          {
            fieldKey: 'offers_haul_in_spot',
            type: 'toggle',
            label: 'Haul-in Spot',
            helpText: 'Guests can bring horses for day use',
            required: false,
            fieldOrder: 3,
          },
          {
            fieldKey: 'offers_layover',
            type: 'toggle',
            label: 'Layover',
            helpText: 'Short-term stopover for traveling horses',
            required: false,
            fieldOrder: 4,
          },
          {
            fieldKey: 'offers_guided_overnight',
            type: 'toggle',
            label: 'Guided Overnight',
            helpText: 'Guided overnight trail rides',
            required: false,
            fieldOrder: 5,
          },
          {
            fieldKey: 'offers_guided_day_only',
            type: 'toggle',
            label: 'Guided Day Only',
            helpText: 'Guided day rides',
            required: false,
            fieldOrder: 6,
          },
        ],
      },
      // Step 2: Arrival & Parking
      {
        title: 'Arrival & Parking',
        description: 'Describe the parking and arrival options',
        stepOrder: 2,
        progressPercent: 50,
        fields: [
          {
            fieldKey: 'rv_hookups',
            type: 'toggle',
            label: 'RV Hookups',
            helpText: 'Full RV hookups available',
            required: false,
            fieldOrder: 1,
          },
          {
            fieldKey: 'dry_rv_parking',
            type: 'toggle',
            label: 'Dry RV Parking',
            helpText: 'RV parking without hookups',
            required: false,
            fieldOrder: 2,
          },
          {
            fieldKey: 'boondocking',
            type: 'toggle',
            label: 'Boondocking',
            helpText: 'Off-grid camping available',
            required: false,
            fieldOrder: 3,
          },
          {
            fieldKey: 'no_human_lodging',
            type: 'toggle',
            label: 'No Human Lodging',
            helpText: 'Horse-only accommodations',
            required: false,
            fieldOrder: 4,
          },
          {
            fieldKey: 'other_accommodations',
            type: 'text',
            label: 'Other Accommodations',
            helpText: 'Describe any other accommodation options',
            placeholder: 'e.g., Covered stalls, Pasture access',
            required: false,
            fieldOrder: 5,
          },
        ],
      },
      // Step 3: Insurance
      {
        title: 'Insurance',
        description: 'Upload your insurance documentation',
        stepOrder: 3,
        progressPercent: 75,
        fields: [
          {
            fieldKey: 'has_own_insurance',
            type: 'toggle',
            label: 'Do you have liability insurance?',
            helpText: 'Liability insurance is recommended for all hosts',
            required: false,
            fieldOrder: 1,
          },
          {
            fieldKey: 'insurance_document',
            type: 'file_upload',
            label: 'Upload Insurance Document',
            helpText: 'PDF or image of your insurance certificate',
            required: false,
            fieldOrder: 2,
            validations: {
              allowedTypes: ['pdf', 'jpg', 'jpeg', 'png'],
              maxSize: 5,
            },
          },
        ],
      },
      // Step 4: Capacity
      {
        title: 'Capacity',
        description: 'Set your maximum capacity limits',
        stepOrder: 4,
        progressPercent: 90,
        fields: [
          {
            fieldKey: 'max_guests',
            type: 'number',
            label: 'Maximum Guests',
            helpText: 'Maximum number of guests you can accommodate',
            required: false,
            fieldOrder: 1,
            validations: {
              min: 1,
              max: 50,
            },
          },
          {
            fieldKey: 'max_horses',
            type: 'number',
            label: 'Maximum Horses',
            helpText: 'Maximum number of horses you can accommodate',
            required: false,
            fieldOrder: 2,
            validations: {
              min: 1,
              max: 100,
            },
          },
          {
            fieldKey: 'max_trailer_size',
            type: 'text',
            label: 'Maximum Trailer Size',
            helpText: 'e.g., 3-horse slant, 4-horse gooseneck',
            placeholder: 'e.g., 4-horse gooseneck',
            required: false,
            fieldOrder: 3,
          },
        ],
      },
      // Step 5: Amenities
      {
        title: 'Amenities',
        description: 'Additional amenities you provide',
        stepOrder: 5,
        progressPercent: 100,
        fields: [
          {
            fieldKey: 'feed_and_watering',
            type: 'toggle',
            label: 'Feed & Watering',
            helpText: 'Feed and water provided',
            required: false,
            fieldOrder: 1,
          },
          {
            fieldKey: 'additional_bedding',
            type: 'toggle',
            label: 'Additional Bedding',
            helpText: 'Extra bedding available',
            required: false,
            fieldOrder: 2,
          },
          {
            fieldKey: 'shared_use_spaces',
            type: 'toggle',
            label: 'Shared Use Spaces',
            helpText: 'Shared indoor/outdoor areas',
            required: false,
            fieldOrder: 3,
          },
          {
            fieldKey: 'security_systems',
            type: 'toggle',
            label: 'Security Systems',
            helpText: '24/7 security monitoring',
            required: false,
            fieldOrder: 4,
          },
          {
            fieldKey: 'riding_areas',
            type: 'toggle',
            label: 'Riding Areas',
            helpText: 'Dedicated riding arenas or trails',
            required: false,
            fieldOrder: 5,
          },
          {
            fieldKey: 'riding_opportunities',
            type: 'checkbox_group',
            label: 'Riding Opportunities',
            helpText: 'Select available riding options',
            required: false,
            fieldOrder: 6,
            options: [
              { value: 'trails', label: 'On-site Trails' },
              { value: 'arena', label: 'Indoor Arena' },
              { value: 'round_pen', label: 'Round Pen' },
              { value: 'pasture', label: 'Pasture Riding' },
              { value: 'beach', label: 'Beach Riding' },
            ],
          },
        ],
      },
    ],
  });

  await formRepo.save(businessProfileForm);
  console.log('Form "Business Profile Setup" created (formKey: business_profile, version: 1)');
  console.log('  Steps seeded: 5');
  console.log('  Fields seeded: 22 (6 + 5 + 2 + 3 + 6)');
  console.log('Form seeding completed!');
}

(async () => {
  const ds = await dataSource.initialize();
  try {
    await seed(ds);
  } finally {
    await ds.destroy();
  }
})().then(
  () => process.exit(0),
  (err) => { console.error(err); process.exit(1); },
);
