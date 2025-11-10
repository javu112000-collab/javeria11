const axios = require('axios');

// Test configuration
const BASE_URL = 'http://localhost:5000';
const API_BASE = `${BASE_URL}/api`;

// Test data
const testContact = {
  name: 'John Doe',
  email: 'john.doe@testcompany.com',
  phone: '+1-555-0123',
  company: 'Test Company Inc',
  role: 'user',
  designation: 'Software Engineer',
  linkedin: 'https://linkedin.com/in/johndoe'
};

const testCompany = {
  name: 'Test Company Inc',
  industry: 'Technology',
  contact: 'john.doe@testcompany.com',
  esg_score: 85
};

// Test results tracking
let testResults = {
  passed: 0,
  failed: 0,
  tests: []
};

function logTest(testName, passed, message = '') {
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${status}: ${testName}${message ? ' - ' + message : ''}`);
  
  testResults.tests.push({ name: testName, passed, message });
  if (passed) testResults.passed++;
  else testResults.failed++;
}

async function testContactsAPI() {
  console.log('\n🧪 Testing Contacts API...\n');
  
  let contactId = null;
  
  try {
    // Test 1: Create Contact
    console.log('1. Testing Contact Creation...');
    const createResponse = await axios.post(`${API_BASE}/contacts`, testContact);
    contactId = createResponse.data.id;
    
    logTest('Create Contact', 
      createResponse.status === 201 && createResponse.data.name === testContact.name,
      `Created contact with ID: ${contactId}`
    );
    
    // Test 2: Get All Contacts
    console.log('2. Testing Get All Contacts...');
    const getAllResponse = await axios.get(`${API_BASE}/contacts`);
    const contactExists = getAllResponse.data.some(c => c.id === contactId);
    
    logTest('Get All Contacts', 
      getAllResponse.status === 200 && contactExists,
      `Found ${getAllResponse.data.length} contacts`
    );
    
    // Test 3: Update Contact
    console.log('3. Testing Contact Update...');
    const updatedData = { ...testContact, designation: 'Senior Software Engineer' };
    const updateResponse = await axios.put(`${API_BASE}/contacts/${contactId}`, updatedData);
    
    logTest('Update Contact', 
      updateResponse.status === 200 && updateResponse.data.designation === 'Senior Software Engineer',
      'Updated designation successfully'
    );
    
    // Test 4: Delete Contact
    console.log('4. Testing Contact Deletion...');
    const deleteResponse = await axios.delete(`${API_BASE}/contacts/${contactId}`);
    
    logTest('Delete Contact', 
      deleteResponse.status === 200,
      'Contact deleted successfully'
    );
    
    // Test 5: Verify Contact Deleted
    console.log('5. Verifying Contact Deletion...');
    const verifyResponse = await axios.get(`${API_BASE}/contacts`);
    const contactStillExists = verifyResponse.data.some(c => c.id === contactId);
    
    logTest('Verify Contact Deleted', 
      !contactStillExists,
      'Contact no longer exists in database'
    );
    
  } catch (error) {
    logTest('Contacts API Error', false, error.message);
    console.error('Contacts API Error:', error.response?.data || error.message);
  }
}

async function testCompaniesAPI() {
  console.log('\n🏢 Testing Companies API...\n');
  
  let companyId = null;
  
  try {
    // Test 1: Create Company
    console.log('1. Testing Company Creation...');
    const createResponse = await axios.post(`${API_BASE}/companies`, testCompany);
    companyId = createResponse.data.id;
    
    logTest('Create Company', 
      createResponse.status === 201 && createResponse.data.name === testCompany.name,
      `Created company with ID: ${companyId}`
    );
    
    // Test 2: Get All Companies
    console.log('2. Testing Get All Companies...');
    const getAllResponse = await axios.get(`${API_BASE}/companies`);
    const companyExists = getAllResponse.data.some(c => c.id === companyId);
    
    logTest('Get All Companies', 
      getAllResponse.status === 200 && companyExists,
      `Found ${getAllResponse.data.length} companies`
    );
    
    // Test 3: Get Single Company
    console.log('3. Testing Get Single Company...');
    const getSingleResponse = await axios.get(`${API_BASE}/companies/${companyId}`);
    
    logTest('Get Single Company', 
      getSingleResponse.status === 200 && getSingleResponse.data.id === companyId,
      'Retrieved company details successfully'
    );
    
    // Test 4: Update Company
    console.log('4. Testing Company Update...');
    const updatedData = { ...testCompany, esg_score: 90 };
    const updateResponse = await axios.put(`${API_BASE}/companies/${companyId}`, updatedData);
    
    logTest('Update Company', 
      updateResponse.status === 200 && updateResponse.data.esg_score === 90,
      'Updated ESG score successfully'
    );
    
    // Test 5: Delete Company
    console.log('5. Testing Company Deletion...');
    const deleteResponse = await axios.delete(`${API_BASE}/companies/${companyId}`);
    
    logTest('Delete Company', 
      deleteResponse.status === 200,
      'Company deleted successfully'
    );
    
    // Test 6: Verify Company Deleted
    console.log('6. Verifying Company Deletion...');
    try {
      await axios.get(`${API_BASE}/companies/${companyId}`);
      logTest('Verify Company Deleted', false, 'Company still exists');
    } catch (error) {
      logTest('Verify Company Deleted', 
        error.response?.status === 404,
        'Company no longer exists in database'
      );
    }
    
  } catch (error) {
    logTest('Companies API Error', false, error.message);
    console.error('Companies API Error:', error.response?.data || error.message);
  }
}

async function testIntegration() {
  console.log('\n🔗 Testing Contacts-Companies Integration...\n');
  
  let contactId = null;
  let companyId = null;
  
  try {
    // Test 1: Create Company First
    console.log('1. Creating Company for Integration Test...');
    const companyResponse = await axios.post(`${API_BASE}/companies`, testCompany);
    companyId = companyResponse.data.id;
    
    // Test 2: Create Contact with Existing Company
    console.log('2. Creating Contact with Existing Company...');
    const contactResponse = await axios.post(`${API_BASE}/contacts`, testContact);
    contactId = contactResponse.data.id;
    
    logTest('Contact-Company Integration', 
      contactResponse.status === 201 && contactResponse.data.company === testCompany.name,
      'Contact linked to company successfully'
    );
    
    // Test 3: Verify Company Has Contact Count
    console.log('3. Verifying Company-Contact Relationship...');
    const companiesResponse = await axios.get(`${API_BASE}/companies`);
    const contactsResponse = await axios.get(`${API_BASE}/contacts`);
    
    const company = companiesResponse.data.find(c => c.id === companyId);
    const contactsForCompany = contactsResponse.data.filter(c => c.company === company.name);
    
    logTest('Company-Contact Relationship', 
      contactsForCompany.length > 0,
      `Company has ${contactsForCompany.length} associated contacts`
    );
    
    // Cleanup
    console.log('4. Cleaning up integration test data...');
    if (contactId) await axios.delete(`${API_BASE}/contacts/${contactId}`);
    if (companyId) await axios.delete(`${API_BASE}/companies/${companyId}`);
    
  } catch (error) {
    logTest('Integration Test Error', false, error.message);
    console.error('Integration Test Error:', error.response?.data || error.message);
  }
}

async function testServerConnection() {
  console.log('🔌 Testing Server Connection...\n');
  
  try {
    const response = await axios.get(`${API_BASE}/test`);
    logTest('Server Connection', 
      response.status === 200 && response.data.ok === true,
      'Server is running and responding'
    );
  } catch (error) {
    logTest('Server Connection', false, 'Server is not responding');
    console.error('Server connection failed:', error.message);
    return false;
  }
  return true;
}

async function runAllTests() {
  console.log('🚀 Starting CRM Contacts & Companies Test Suite\n');
  console.log('=' .repeat(60));
  
  // Test server connection first
  const serverOnline = await testServerConnection();
  if (!serverOnline) {
    console.log('\n❌ Server is not running. Please start the server first:');
    console.log('   cd server && npm start');
    return;
  }
  
  // Run all tests
  await testContactsAPI();
  await testCompaniesAPI();
  await testIntegration();
  
  // Print summary
  console.log('\n' + '=' .repeat(60));
  console.log('📊 TEST SUMMARY');
  console.log('=' .repeat(60));
  console.log(`✅ Passed: ${testResults.passed}`);
  console.log(`❌ Failed: ${testResults.failed}`);
  console.log(`📈 Success Rate: ${((testResults.passed / (testResults.passed + testResults.failed)) * 100).toFixed(1)}%`);
  
  if (testResults.failed > 0) {
    console.log('\n❌ Failed Tests:');
    testResults.tests.filter(t => !t.passed).forEach(test => {
      console.log(`   • ${test.name}: ${test.message}`);
    });
  }
  
  console.log('\n🎉 Test suite completed!');
}

// Run tests if this file is executed directly
if (require.main === module) {
  runAllTests().catch(console.error);
}

module.exports = { runAllTests, testContactsAPI, testCompaniesAPI, testIntegration };